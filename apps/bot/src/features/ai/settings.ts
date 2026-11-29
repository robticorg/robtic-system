import mongoose from "mongoose";
import type { AiDiscordSettings } from "./trigger";

/**
 * A server's Robtic AI settings, read from the collections the dashboard writes (same database):
 *   aidiscordsettings  { guildId, ...AiDiscordSettings }   System dashboard → Robtic AI
 *   aiadmin            { _id: 'settings', servers: [{ guildId }] }   admin.robtic.org → Discord → AI servers
 * Cached for 15 s, so switching it off or taking a server off the test list stops the bot within 15 s. The backend
 * checks again on every question, so a stale cache can't get an answer through.
 */

const TTL_MS = 15_000;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The chatbot's settings, over the defaults. */
function funOf(v: unknown): AiDiscordSettings["fun"] {
    const f = (v ?? {}) as Record<string, unknown>;
    return {
        enabled: f.enabled === true,
        channelId: typeof f.channelId === "string" && f.channelId ? f.channelId : null,
        roleIds: strs(f.roleIds),
        perMemberDay: typeof f.perMemberDay === "number" ? f.perMemberDay : 20,
        name: typeof f.name === "string" && f.name.trim() ? f.name : "Robo",
        personality: typeof f.personality === "string" ? f.personality : "",
    };
}

let open: { at: number; ids: Set<string> } | null = null;
const cache = new Map<string, { at: number; s: AiDiscordSettings | null }>();

async function testServers(now: number): Promise<Set<string>> {
    if (open && now - open.at < TTL_MS) return open.ids;
    const doc = await mongoose.connection.collection("aiadmin").findOne({ _id: "settings" as never }, { projection: { servers: 1 } });
    const ids = new Set<string>(Array.isArray(doc?.servers) ? doc.servers.map((s: { guildId?: unknown }) => String(s?.guildId ?? "")) : []);
    open = { at: now, ids };
    return ids;
}

/** The server's settings when Robtic AI is on there (test list + switched on), otherwise null. Never throws. */
export async function aiSettingsFor(guildId: string): Promise<AiDiscordSettings | null> {
    const now = Date.now();
    const hit = cache.get(guildId);
    if (hit && now - hit.at < TTL_MS) return hit.s;
    let s: AiDiscordSettings | null = null;
    try {
        if ((await testServers(now)).has(guildId)) {
            const d = await mongoose.connection.collection("aidiscordsettings").findOne({ guildId });
            if (d?.enabled === true) {
                s = {
                    enabled: true,
                    channelId: typeof d.channelId === "string" && d.channelId ? d.channelId : null,
                    prefix: typeof d.prefix === "string" ? d.prefix : "",
                    mention: d.mention !== false,
                    roleIds: strs(d.roleIds),
                    instructions: typeof d.instructions === "string" ? d.instructions : "",
                    fun: funOf(d.fun),
                };
            }
        }
    } catch {
        s = null; // database hiccup: stay quiet this time
    }
    cache.set(guildId, { at: now, s });
    if (cache.size > 5_000) for (const [k, v] of cache) if (now - v.at >= TTL_MS) cache.delete(k);
    return s;
}
