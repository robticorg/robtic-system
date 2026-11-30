import { AuditLogSettings, type AuditLogSettingsDoc } from "@database/models/AuditLogSettings";

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; value: AuditLogSettingsDoc }>();

const empty = (guildId: string): AuditLogSettingsDoc => ({ guildId, categories: {}, events: {}, broken: {} });

export class AuditLogSettingsRepository {
    /** A server's log settings (defaults when it has none). Cached 30 s: the poster reads it for every event. */
    static async get(guildId: string): Promise<AuditLogSettingsDoc> {
        const hit = cache.get(guildId);
        if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
        const doc = await AuditLogSettings.findOne({ guildId }).lean<AuditLogSettingsDoc>();
        const value = doc ? { guildId, categories: doc.categories ?? {}, events: doc.events ?? {}, broken: doc.broken ?? {} } : empty(guildId);
        cache.set(guildId, { at: Date.now(), value });
        return value;
    }

    /** Remembers that a log destination doesn't work (shown on the dashboard). `key` is an event key or a category. */
    static async markBroken(guildId: string, key: string, reason: string): Promise<void> {
        const cached = cache.get(guildId)?.value;
        if (cached?.broken[key] === reason) return;
        await AuditLogSettings.updateOne({ guildId }, { $set: { [`broken.${key}`]: reason }, $setOnInsert: { categories: {}, events: {} } }, { upsert: true });
        if (cached) cached.broken[key] = reason;
    }

    static async clearBroken(guildId: string, key: string): Promise<void> {
        const cached = cache.get(guildId)?.value;
        if (cached && !cached.broken[key]) return;
        await AuditLogSettings.updateOne({ guildId }, { $unset: { [`broken.${key}`]: 1 } });
        if (cached) delete cached.broken[key];
    }

    /** First-time settings for a server that has none (the migration). Never overwrites. */
    static async createIfMissing(doc: AuditLogSettingsDoc): Promise<boolean> {
        const res = await AuditLogSettings.updateOne({ guildId: doc.guildId }, { $setOnInsert: { categories: doc.categories, events: doc.events, broken: {} } }, { upsert: true });
        return res.upsertedCount > 0;
    }
}
