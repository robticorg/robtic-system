import type { Document } from "mongoose";
import { XPSettings, type IXPSettings } from "@database/models/XPSettings";

/**
 * Levels & XP settings are written by the dashboard and read on every message (excluded channels, allowed roles), so
 * each server's settings are read once a minute and served from that copy.
 */
const CACHE_TTL_MS = 60_000;
export type XPSettingsData = Omit<IXPSettings, keyof Document>;
const cache = new Map<string, { at: number; settings: Promise<XPSettingsData | null> }>();

export class XPSettingsRepository {
    /** The server's XP settings (read-only copy, at most a minute old), or null when it has none. */
    static get(guildId: string): Promise<XPSettingsData | null> {
        const hit = cache.get(guildId);
        if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.settings;
        const settings = XPSettings.findOne({ guildId }).lean<XPSettingsData>().exec()
            .catch(err => { cache.delete(guildId); throw err; });
        cache.set(guildId, { at: Date.now(), settings });
        return settings;
    }
}
