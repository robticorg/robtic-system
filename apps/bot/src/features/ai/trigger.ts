/**
 * Robtic AI in Discord (robtic-discord Documents/robtic_ai_plan_1b.md): which messages are questions, and for which
 * mode: the agent (staff, read-only) or the fun chatbot. Pure: the event handler passes in what it needs, so the rules
 * are checked without Discord (scripts/ai-check.ts).
 */

export interface AiDiscordFun {
    enabled: boolean;
    channelId: string | null;
    roleIds: string[];
    perMemberDay: number;
    name: string;
    personality: string;
}

/** A server's settings, as the dashboard saves them in `aidiscordsettings` (robtic-discord libs/shared/src/ai.ts). */
export interface AiDiscordSettings {
    enabled: boolean;
    channelId: string | null;
    prefix: string;
    mention: boolean;
    roleIds: string[];
    instructions: string;
    fun: AiDiscordFun;
}

export type AiMode = "agent" | "fun";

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

const inChannel = (m: TriggerMessage, id: string | null) => id !== null && (m.channelId === id || m.parentId === id);

/**
 * The question in this message and its mode, or null when it isn't one.
 * - In the chatbot's channel, every message (mention removed) is for the chatbot; commands stay commands.
 * - The agent's prefix comes next (it wins over the command prefix, e.g. `?ask` with commands on `?`), then a
 *   mention, then the agent's channel.
 */
export function aiTrigger(m: TriggerMessage, s: AiDiscordSettings, commandPrefix: string): { question: string; mode: AiMode } | null {
    if (!s.enabled || m.authorBot || m.webhookId) return null;
    const text = m.content.trim();
    const mention = new RegExp(`<@!?${m.botId}>`, "g");
    const q = (v: string, mode: AiMode) => (v.trim() ? { question: v.trim(), mode } : null);
    const isCommand = commandPrefix !== "" && text.startsWith(commandPrefix);

    if (s.fun?.enabled && inChannel(m, s.fun.channelId)) {
        if (isCommand && !(s.prefix && text.startsWith(s.prefix))) return null;
        return q(text.replace(mention, " "), "fun");
    }

    // A prefix that ends in a letter or digit ("ai", "?a") must be followed by a space, so "airplane" and "?avatar"
    // aren't questions; one ending in punctuation ("!!") needs nothing after it.
    if (s.prefix && text.startsWith(s.prefix)) {
        const rest = text.slice(s.prefix.length);
        const wordEnd = /[\p{L}\p{N}]$/u.test(s.prefix);
        if (!wordEnd || rest === "" || /^\s/.test(rest)) return q(rest, "agent");
    }

    if (s.mention && m.mentionsBot && mention.test(text)) return q(text.replace(mention, " "), "agent");

    if (inChannel(m, s.channelId)) {
        if (isCommand) return null;
        return q(text, "agent");
    }
    return null;
}

/** An answer cut to fit one Discord message. */
export function cutForDiscord(text: string, max = DISCORD_ANSWER_MAX): string {
    return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
