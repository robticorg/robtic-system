import { TempVoicePref, TempVoiceRoom, TempVoiceSettings, type ITempVoicePref, type ITempVoiceRoom } from "@database/models/TempVoice";
import { resolveTvControls, resolveTvHub, type TvControls, type TvHub, type TvRules } from "@constants/temp-voice";

/** A server's temp voice settings with defaults filled in (the board's look is passed through as the dashboard saved it). */
export interface ResolvedTempVoice {
    hubs: TvHub[];
    board: { look: Record<string, unknown>; controls: TvControls };
    rules: TvRules;
    fixedBoards: { channelId: string; messageId: string; signature: string }[];
    updatedAt: number;
}

const CACHE_MS = 15_000;
const cache = new Map<string, { value: ResolvedTempVoice | null; until: number }>();

export class TempVoiceRepository {
    /** The settings, or null when the server never saved any. Cached briefly: the voice handler reads them a lot. */
    static async settings(guildId: string): Promise<ResolvedTempVoice | null> {
        const hit = cache.get(guildId);
        if (hit && hit.until > Date.now()) return hit.value;
        const doc = await TempVoiceSettings.findOne({ guildId }).lean();
        const value = doc ? resolve(doc as unknown as Record<string, unknown>) : null;
        cache.set(guildId, { value, until: Date.now() + CACHE_MS });
        return value;
    }

    static forget(guildId: string): void { cache.delete(guildId); }

    /** Servers that have temp voice settings (for start-up recovery and the fixed boards). */
    static async guildIds(): Promise<string[]> {
        return (await TempVoiceSettings.find({}, { guildId: 1 }).lean()).map((d) => d.guildId);
    }

    static async setFixedBoards(guildId: string, boards: ResolvedTempVoice["fixedBoards"]): Promise<void> {
        await TempVoiceSettings.updateOne({ guildId }, { $set: { fixedBoards: boards } });
        this.forget(guildId);
    }

    /* ------------------------------------------------------------------ rooms */

    static openRooms(guildId: string): Promise<ITempVoiceRoom[]> {
        return TempVoiceRoom.find({ guildId, closedAt: null });
    }

    static allOpenRooms(): Promise<ITempVoiceRoom[]> {
        return TempVoiceRoom.find({ closedAt: null });
    }

    static room(channelId: string): Promise<ITempVoiceRoom | null> {
        return TempVoiceRoom.findOne({ channelId, closedAt: null });
    }

    static ownedBy(guildId: string, userId: string): Promise<ITempVoiceRoom | null> {
        return TempVoiceRoom.findOne({ guildId, ownerId: userId, closedAt: null });
    }

    static create(data: Partial<ITempVoiceRoom> & { guildId: string; channelId: string; hubId: string; ownerId: string }): Promise<ITempVoiceRoom> {
        return TempVoiceRoom.create(data);
    }

    static update(channelId: string, set: Partial<ITempVoiceRoom>): Promise<ITempVoiceRoom | null> {
        return TempVoiceRoom.findOneAndUpdate({ channelId, closedAt: null }, { $set: set }, { returnDocument: "after" });
    }

    static async close(channelId: string): Promise<void> {
        await TempVoiceRoom.updateOne({ channelId, closedAt: null }, { $set: { closedAt: new Date(), members: 0 } });
    }

    /** Whether a channel is (or was) a temp room: the audit log skips their create/delete. */
    static async isRoom(channelId: string): Promise<boolean> {
        return Boolean(await TempVoiceRoom.exists({ channelId }));
    }

    /* ------------------------------------------------------------------ remembered settings */

    static async pref(guildId: string, userId: string): Promise<ITempVoicePref | null> {
        return (await TempVoicePref.findOne({ guildId, userId }).lean()) as ITempVoicePref | null;
    }

    static async savePref(guildId: string, userId: string, set: Partial<ITempVoicePref>): Promise<void> {
        await TempVoicePref.updateOne({ guildId, userId }, { $set: set }, { upsert: true });
    }

    static async resetPref(guildId: string, userId: string): Promise<void> {
        await TempVoicePref.deleteOne({ guildId, userId });
    }
}

function resolve(doc: Record<string, unknown>): ResolvedTempVoice {
    const board = (doc.board ?? {}) as Record<string, unknown>;
    const rules = (doc.rules ?? {}) as Partial<TvRules>;
    return {
        hubs: (Array.isArray(doc.hubs) ? doc.hubs : []).map((h) => resolveTvHub(h as Partial<TvHub>)).filter((h): h is TvHub => h !== null),
        board: { look: board, controls: resolveTvControls(board.controls) },
        rules: {
            staffRoleId: typeof rules.staffRoleId === "string" ? rules.staffRoleId : null,
            bannedWords: Array.isArray(rules.bannedWords) ? rules.bannedWords.filter((w): w is string => typeof w === "string") : [],
            remember: rules.remember !== false,
        },
        fixedBoards: Array.isArray(doc.fixedBoards) ? (doc.fixedBoards as ResolvedTempVoice["fixedBoards"]) : [],
        updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.getTime() : 0,
    };
}
