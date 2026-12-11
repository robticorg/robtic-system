import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type MessageEditOptions, type MessageReplyOptions } from "discord.js";
import { L } from "@utils";
import { cutForDiscord, type AiMode } from "./trigger";

/**
 * What Robtic AI sends in Discord. Every payload sets allowedMentions so an answer (the model's words) can never ping
 * anyone: no @everyone, roles or members, and the reply doesn't ping its author.
 */

export const AI_FAQ_URL = "https://robtic.org/support";
export const aiLeftId = (mode: AiMode, guildId: string) => `ai_left_${mode}_${guildId}`;

export function thinkingPayload(): MessageReplyOptions {
    return { content: L("<:help:1578748739151994951> Thinking…", "<:help:1578748739151994951> يفكّر…"), allowedMentions: { parse: [], repliedUser: false } };
}

const robticHost = (url: string) => {
    try {
        const h = new URL(url).hostname;
        return h === "robtic.org" || h.endsWith(".robtic.org");
    } catch {
        return false;
    }
};

/**
 * The model's words made safe to post as Robtic System. A member can try to make the AI write a disguised link
 * ("[Claim Nitro](https://phish…)"):
 * - masked links stay links only to robtic.org;
 * - any other link shows as plain text, with no preview card (`<…>`);
 * - @everyone and @here are broken with a zero-width space, as a second guard after allowedMentions.
 */
export function safeForDiscord(text: string): string {
    return text
        .replace(/\[([^\]\n]{1,200})\]\((\S+?)\)/g, (all, label: string, url: string) => (robticHost(url) ? all : `${label} (<${url}>)`))
        .replace(/(^|[\s(])(https?:\/\/[^\s<>)]+)/g, (all, pre: string, url: string) => (robticHost(url) ? all : `${pre}<${url}>`))
        .replace(/@(everyone|here)/gi, "@​$1");
}

const relative = (moreAt: string | null) => (moreAt ? `<t:${Math.floor(Date.parse(moreAt) / 1000)}:R>` : null);

/**
 * The line for someone over a limit. Fun (per member): "slow down" for a burst, "none left today" for the day.
 * Agent (the whole server shares one allowance): the server's day or week is used up, or it's busy with a burst.
 */
export function limitLine(c: { blocked?: "day" | "week" | "burst"; left?: number; moreAt: string | null }, mode: AiMode = "fun"): string {
    const when = relative(c.moreAt);
    if (mode === "agent") {
        if (c.blocked === "burst") return when ? L(`The agent is busy with a lot of questions. Try again ${when}.`, `الوكيل مشغول بأسئلة كثيرة. حاول مرة أخرى ${when}.`) : L("The agent is busy with a lot of questions. Try again in a few minutes.", "الوكيل مشغول بأسئلة كثيرة. حاول بعد بضع دقائق.");
        const week = c.blocked === "week";
        if (when) return week ? L(`This server has used this week’s Robtic AI allowance. More ${when}.`, `استخدم هذا السيرفر حصة ذكاء Robtic لهذا الأسبوع. المزيد ${when}.`) : L(`This server has used today’s Robtic AI allowance. More ${when}.`, `استخدم هذا السيرفر حصة ذكاء Robtic لليوم. المزيد ${when}.`);
        return week ? L("This server has used this week’s Robtic AI allowance.", "استخدم هذا السيرفر حصة ذكاء Robtic لهذا الأسبوع.") : L("This server has used today’s Robtic AI allowance.", "استخدم هذا السيرفر حصة ذكاء Robtic لليوم.");
    }
    if (c.blocked === "burst" && (c.left ?? 0) > 0) {
        return when ? L(`Slow down a little: try again ${when}.`, `تمهّل قليلًا: حاول مرة أخرى ${when}.`) : L("Slow down a little: try again in a few minutes.", "تمهّل قليلًا: حاول بعد بضع دقائق.");
    }
    return leftLine(0, c.moreAt);
}

/**
 * The finished answer, with a usage button and the FAQ link. Fun: the member's answers left today. Agent: how much
 * of the server's shared allowance is used today (no per-person limit).
 */
export function answerPayload(text: string, guildId: string, u: { mode: AiMode; left?: number; usedPct?: number }): MessageEditOptions {
    const label = u.mode === "fun"
        ? L(`<:message:1578748878294089808> ${u.left ?? 0} answers left today`, `<:message:1578748878294089808> متبقي ${u.left ?? 0} إجابة اليوم`)
        : L(`📊 Server: ${u.usedPct ?? 0}% of today used`, `📊 السيرفر: استُخدم ${u.usedPct ?? 0}% من اليوم`);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(aiLeftId(u.mode, guildId)).setStyle(ButtonStyle.Secondary).setLabel(label),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(AI_FAQ_URL).setLabel(L("FAQ", "الأسئلة الشائعة")).setEmoji("<:help:1578748739151994951>"),
    );
    return { content: cutForDiscord(safeForDiscord(text)), components: [row], allowedMentions: { parse: [] } };
}

/** A short line instead of an answer (a refusal, or busy). */
export function noticePayload(text: string): MessageEditOptions & MessageReplyOptions {
    return { content: cutForDiscord(safeForDiscord(text)), components: [], allowedMentions: { parse: [] } };
}

/** "8 left. More at 14:20" in the server's language, with Discord's own time format (shown in each reader's zone). */
export function leftLine(left: number, moreAt: string | null): string {
    const when = moreAt ? `<t:${Math.floor(Date.parse(moreAt) / 1000)}:t>` : null;
    if (left === 0) return when ? L(`No answers left today. More at ${when}.`, `لا إجابات متبقية اليوم. المزيد عند ${when}.`) : L("No answers left today.", "لا إجابات متبقية اليوم.");
    return when ? L(`${left} answers left today. More at ${when}.`, `متبقي ${left} إجابة اليوم. المزيد عند ${when}.`) : L(`${left} answers left today.`, `متبقي ${left} إجابة اليوم.`);
}

/** The agent's usage button, privately: how much of the server's shared day is used. */
export function serverUsageLine(usedPct: number): string {
    return L(`This server has used ${usedPct}% of today’s Robtic AI allowance. Everyone with an agent role shares it.`, `استخدم هذا السيرفر ${usedPct}% من حصة ذكاء Robtic لليوم. يتشاركها كل من لديه رتبة الوكيل.`);
}
