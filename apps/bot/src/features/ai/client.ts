import type { AiMode } from "./trigger";

/**
 * Calls Robtic AI in the dashboard backend (robtic-discord apps/backend/main/src/ai/discord.ts) with the shared key.
 * Settings from the Vault: RobticAiUrl (https://robtic.org/discord/api/main) and RobticAiKey. Without them every call
 * returns null and the bot stays quiet.
 */

export type AiAnswer =
    /** Fun: `left` = the member's answers left today. Agent: `usedPct` = the server's day used. */
    | { ok: true; mode: AiMode; text: string; usageId: string; left?: number; usedPct?: number }
    | { ok: false; code: "off" | "role" | "limit" | "blocked" | "busy"; text: string; moreAt?: string | null };
export interface AiCheck { ok: boolean; code?: "off" | "role" | "limit"; blocked?: "day" | "week" | "burst"; left?: number; usedPct?: number; moreAt: string | null }

export interface AskBody {
    mode: AiMode;
    guildId: string;
    guildName: string;
    channelId: string;
    userId: string;
    userName: string;
    roleIds: string[];
    text: string;
}

function config(): { url: string; key: string } | null {
    const url = process.env.RobticAiUrl?.trim().replace(/\/+$/, "");
    const key = process.env.RobticAiKey?.trim();
    return url && key ? { url, key } : null;
}

async function post<T>(path: string, body: unknown, timeoutMs: number): Promise<T | null> {
    const c = config();
    if (!c) return null;
    const res = await fetch(`${c.url}/internal/ai/discord${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-robtic-ai-key": c.key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Robtic AI answered ${res.status}`);
    return (await res.json()) as T;
}

export const aiClient = {
    configured: () => config() !== null,
    /** May this member ask now, in this mode (no AI call). */
    check: (b: Pick<AskBody, "mode" | "guildId" | "userId" | "roleIds">) => post<AiCheck>("/check", b, 8_000),
    /** The answer: up to a minute (the backend gives up at 50 s). */
    ask: (b: AskBody) => post<AiAnswer>("", b, 60_000),
    /** The answer couldn't be posted: it's free, and it leaves the member's thread. */
    undelivered: (usageId: string) => post<{ ok: boolean }>("/undelivered", { usageId }, 8_000),
};
