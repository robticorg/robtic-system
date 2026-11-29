import { Events, type Message } from "discord.js";
import type { EventConfig } from "@typings/event";
import { Logger } from "@logger";
import { L } from "@utils";
import { aiClient } from "./client";
import { aiQuestionOf } from "./question";
import { answerPayload, limitLine, noticePayload, thinkingPayload } from "./reply";

/**
 * Robtic AI in Discord: check (no reply when it's off or the member can't ask) → "Thinking…" → the answer edited in,
 * with the answers-left button and the FAQ link. A member over their limit gets one short line per window, then
 * silence. Anything that fails on Discord's side (deleted message, missing permission) is logged and dropped.
 */

/** Members already told they're over the limit, until when (guild:user → ms). */
const toldUntil = new Map<string, number>();

async function onMessage(message: Message): Promise<void> {
    if (!aiClient.configured() || !message.inGuild() || message.author.bot) return;
    const q = await aiQuestionOf(message);
    if (!q) return;
    const member = message.member;
    const roleIds = member ? [...member.roles.cache.keys()] : [];
    // Agent limits are server-wide (one notice per server per window); fun limits are per member.
    const who = q.mode === "agent" ? `agent:${message.guildId}:${message.channelId}` : `fun:${message.guildId}:${message.author.id}`;

    const check = await aiClient.check({ mode: q.mode, guildId: message.guildId, userId: message.author.id, roleIds });
    if (!check || check.code === "off" || check.code === "role") return;
    if (check.code === "limit") {
        const now = Date.now();
        if ((toldUntil.get(who) ?? 0) > now) return;
        toldUntil.set(who, check.moreAt ? Date.parse(check.moreAt) : now + 10 * 60_000);
        if (toldUntil.size > 20_000) for (const [k, v] of toldUntil) if (v <= now) toldUntil.delete(k);
        await message.reply({ ...noticePayload(limitLine(check, q.mode)), allowedMentions: { parse: [], repliedUser: false } });
        return;
    }

    if (message.channel.isSendable()) await message.channel.sendTyping().catch(() => null);
    const thinking = await message.reply(thinkingPayload());
    const a = await aiClient.ask({
        mode: q.mode,
        guildId: message.guildId,
        guildName: message.guild.name,
        channelId: message.channelId,
        userId: message.author.id,
        userName: member?.displayName ?? message.author.username,
        roleIds,
        text: q.question,
    }).catch((e: Error) => {
        Logger.warn(`Robtic AI: the answer request failed (${e.message})`, "ai");
        return null;
    });
    const payload = a?.ok ? answerPayload(a.text, message.guildId, a) : noticePayload(a?.text ?? L("Robtic AI is busy. Try again in a minute.", "ذكاء Robtic مشغول. حاول بعد دقيقة."));
    await thinking.edit(payload).catch(async (e: Error) => {
        // Deleted, or no permission any more: the member never saw it, so it doesn't count.
        if (a?.ok) await aiClient.undelivered(a.usageId).catch(() => null);
        throw e;
    });
}

export default [
    {
        name: Events.MessageCreate,
        execute: (message) => {
            onMessage(message).catch((e: Error) => Logger.warn(`Robtic AI: couldn't reply (${e.message})`, "ai"));
        },
    } satisfies EventConfig<Events.MessageCreate>,
];
