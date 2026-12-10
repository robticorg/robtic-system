import { Shortcut, type IShortcutDoc } from "@database/models/Shortcut";

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { shortcuts: IShortcutDoc[]; expiresAt: number }>();

export class ShortcutRepository {
    /**
     * Every shortcut for a guild, cached.
     *
     * The message listener consults this on each message, so the common case — a guild with a
     * handful of triggers and a message that matches none of them — must not cost a query.
     */
    static async listCached(guildId: string): Promise<IShortcutDoc[]> {
        const hit = cache.get(guildId);
        if (hit && hit.expiresAt > Date.now()) return hit.shortcuts;

        const shortcuts = await Shortcut.find({ guildId }).sort({ trigger: 1 });
        cache.set(guildId, { shortcuts, expiresAt: Date.now() + CACHE_TTL_MS });
        return shortcuts;
    }

    static async list(guildId: string): Promise<IShortcutDoc[]> {
        return Shortcut.find({ guildId }).sort({ trigger: 1 });
    }

    static async find(guildId: string, trigger: string): Promise<IShortcutDoc | null> {
        return Shortcut.findOne({ guildId, trigger: trigger.toLowerCase() });
    }

    static async remove(guildId: string, trigger: string): Promise<IShortcutDoc | null> {
        const doc = await Shortcut.findOneAndDelete({ guildId, trigger: trigger.toLowerCase() });
        cache.delete(guildId);
        return doc;
    }

    /** Fire-and-forget usage stamp — not cached, and never worth failing a shortcut over. */
    static async recordUse(guildId: string, trigger: string): Promise<void> {
        await Shortcut.updateOne(
            { guildId, trigger: trigger.toLowerCase() },
            { $inc: { uses: 1 }, $set: { lastUsedAt: new Date() } },
        ).catch(() => null);
    }

    static invalidate(guildId: string): void {
        cache.delete(guildId);
    }
}
