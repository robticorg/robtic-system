import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type MessageEditOptions, type MessageReplyOptions } from "discord.js";
import { L } from "@utils";
import { cutForDiscord } from "./trigger";

/**
 * What Robtic AI sends in Discord. Every payload sets allowedMentions so an answer (the model's words) can never ping
 * anyone: no @everyone, roles or members, and the reply doesn't ping its author.
 */

export const AI_FAQ_URL = "https://robtic.org/support";
export const aiLeftId = (guildId: string) => `ai_left_${guildId}`;

export function thinkingPayload(): MessageReplyOptions {
    return { content: L("🤔 Thinking…", "🤔 يفكّر…"), allowedMentions: { parse: [], repliedUser: false } };
}

/** The finished answer, with the answers-left button and the FAQ link. */
export function answerPayload(text: string, left: number, guildId: string): MessageEditOptions {
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(aiLeftId(guildId)).setStyle(ButtonStyle.Secondary).setLabel(L(`💬 ${left} answers left today`, `💬 متبقي ${left} إجابة اليوم`)),
        new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(AI_FAQ_URL).setLabel(L("❓ FAQ", "❓ الأسئلة الشائعة")),
    );
    return { content: cutForDiscord(text), components: [row], allowedMentions: { parse: [] } };
}

/** A short line instead of an answer (a refusal, or busy). */
export function noticePayload(text: string): MessageEditOptions & MessageReplyOptions {
    return { content: cutForDiscord(text), components: [], allowedMentions: { parse: [] } };
}

/** "8 left. More at 14:20" in the server's language, with Discord's own time format (shown in each reader's zone). */
export function leftLine(left: number, moreAt: string | null): string {
    const when = moreAt ? `<t:${Math.floor(Date.parse(moreAt) / 1000)}:t>` : null;
    if (left === 0) return when ? L(`No answers left today. More at ${when}.`, `لا إجابات متبقية اليوم. المزيد عند ${when}.`) : L("No answers left today.", "لا إجابات متبقية اليوم.");
    return when ? L(`${left} answers left today. More at ${when}.`, `متبقي ${left} إجابة اليوم. المزيد عند ${when}.`) : L(`${left} answers left today.`, `متبقي ${left} إجابة اليوم.`);
}
