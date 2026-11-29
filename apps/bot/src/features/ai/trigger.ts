/**
 * Robtic AI in Discord (robtic-discord Documents/robtic_ai_plan_1b.md): which messages are questions for the AI.
 * Pure: the event handler passes in what it needs, so the rules are checked without Discord (scripts/ai-check.ts).
 */

/** A server's settings, as the dashboard saves them in `aidiscordsettings` (robtic-discord libs/shared/src/ai.ts). */
export interface AiDiscordSettings {
    enabled: boolean;
    channelId: string | null;
    prefix: string;
    mention: boolean;
    roleIds: string[];
    perMemberDay: number;
    instructions: string;
}

export interface TriggerMessage {
    content: string;
    authorBot: boolean;
    webhookId: string | null;
    channelId: string;
    /** A thread's parent channel (threads count for their channel). */
    parentId: string | null;
    mentionsBot: boolean;
    botId: string;
}

/** Discord's limit is 2,000; this leaves room for nothing else to break. */
export const DISCORD_ANSWER_MAX = 1_900;

/**
 * The question in this message, or null when it isn't one. The AI prefix comes first (it wins over the command prefix,
 * e.g. `?ask` with commands on `?`), then a mention, then the AI channel. In the AI channel, commands stay commands.
 */
export function aiTrigger(m: TriggerMessage, s: AiDiscordSettings, commandPrefix: string): { question: string } | null {
    if (!s.enabled || m.authorBot || m.webhookId) return null;
    const text = m.content.trim();
    const q = (v: string) => (v.trim() ? { question: v.trim() } : null);

    // A prefix that ends in a letter or digit ("ai", "?a") must be followed by a space, so "airplane" and "?avatar"
    // aren't questions; one ending in punctuation ("?ask?" or "!!") needs nothing after it.
    if (s.prefix && text.startsWith(s.prefix)) {
        const rest = text.slice(s.prefix.length);
        const wordEnd = /[\p{L}\p{N}]$/u.test(s.prefix);
        if (!wordEnd || rest === "" || /^\s/.test(rest)) return q(rest);
    }

    const mention = new RegExp(`<@!?${m.botId}>`, "g");
    if (s.mention && m.mentionsBot && mention.test(text)) return q(text.replace(mention, " "));

    const inChannel = s.channelId !== null && (m.channelId === s.channelId || m.parentId === s.channelId);
    if (inChannel) {
        if (commandPrefix && text.startsWith(commandPrefix)) return null;
        return q(text);
    }
    return null;
}

/** An answer cut to fit one Discord message. */
export function cutForDiscord(text: string, max = DISCORD_ANSWER_MAX): string {
    return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
