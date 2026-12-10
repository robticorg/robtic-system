import type { Document } from "mongoose";
import { ServerConfig, type IServerConfig } from "@database/models/ServerConfig";

/**
 * A server's settings are written by the dashboard and read by the bot on nearly every message (prefix, language,
 * commands channel, line channels), so the bot reads each server's document once a minute and serves every field from
 * that copy. A dashboard change shows within CACHE_TTL_MS.
 */
const CACHE_TTL_MS = 60_000;
export type ServerConfigData = Omit<IServerConfig, keyof Document>;
const cache = new Map<string, { at: number; config: Promise<ServerConfigData | null> }>();

function cached(guildId: string): Promise<ServerConfigData | null> {
    const hit = cache.get(guildId);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.config;
    const config = ServerConfig.findOne({ guildId }).lean<ServerConfigData>().exec()
        .catch(err => { cache.delete(guildId); throw err; });
    cache.set(guildId, { at: Date.now(), config });
    return config;
}

export class ServerConfigRepository {
    /** The server's settings (read-only copy, at most a minute old), or null when it has none yet. */
    static find(guildId: string): Promise<ServerConfigData | null> {
        return cached(guildId);
    }

    /** The server's chosen language, or null when it never chose. */
    static async getLanguage(guildId: string): Promise<"en" | "ar" | null> {
        const language = (await cached(guildId))?.language;
        return language === "en" || language === "ar" ? language : null;
    }

    /** Roles that count as bot administrators here (read inside checkPermissions, before the command defers). */
    static async getBotAdminRolesCached(guildId: string): Promise<string[]> {
        return (await cached(guildId))?.botAdminRoles ?? [];
    }

    static async getPrefix(guildId: string): Promise<string | null> {
        return (await cached(guildId))?.prefix ?? null;
    }

    static async getCommandsChannel(guildId: string): Promise<string | null> {
        return (await cached(guildId))?.commandsChannelId ?? null;
    }

    /** Where joins and leaves go (leave falls back to the join channel) and the custom texts, from the dashboard. */
    static async getInviteConfig(guildId: string): Promise<{ joinChannelId: string | null; leaveChannelId: string | null; messages: Record<string, string>; formats: Record<string, string>; designs: Record<string, unknown>; color: string | null }> {
        const config = await cached(guildId);
        const join = config?.inviteLogChannelId ?? null;
        const messages = Object.fromEntries(Object.entries(config?.inviteMessages ?? {}).filter(([, v]) => typeof v === "string" && v.trim())) as Record<string, string>;
        const formats = Object.fromEntries(Object.entries(config?.inviteFormats ?? {}).filter(([, v]) => typeof v === "string")) as Record<string, string>;
        return { joinChannelId: join, leaveChannelId: config?.inviteLeaveChannelId ?? join, messages, formats, designs: (config?.inviteDesigns ?? {}) as Record<string, unknown>, color: config?.inviteColor ?? null };
    }

    /** Auto-line channels, shortcut words and allowed roles — the message handler needs them per message. */
    static async getLineConfig(guildId: string): Promise<{ channels: string[]; shortcuts: string[]; roleIds: string[] }> {
        const config = await cached(guildId);
        if (!config) return { channels: [], shortcuts: [], roleIds: [] };
        const channels = config.lineChannelIds ?? [];
        const legacy = config.lineChannelId && !channels.includes(config.lineChannelId) ? [config.lineChannelId] : [];
        return { channels: [...channels, ...legacy], shortcuts: config.lineShortcuts ?? [], roleIds: config.lineRoleIds ?? [] };
    }
}
