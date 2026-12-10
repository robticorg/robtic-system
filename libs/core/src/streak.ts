import { StreakRepository, type StreakView } from "@database/repositories";
import { DAY_MS, STREAK_DEFAULTS } from "@constants";

export interface StreakSummary {
    record: StreakView;
    rank: number;
    bestRank: number;
    /** Milliseconds remaining before the next streak claim is available. 0 if claimable now. */
    nextClaimMs: number;
    /** Milliseconds remaining until the streak expires, or null if there's no active streak. */
    expiresInMs: number | null;
    /**
     * Milliseconds left for staff to return a just-lost streak, or null when none is pending.
     *
     * The member is told nothing when their streak breaks or when they post during this window —
     * this field is the only place they can see it, which is why the streak embed renders it.
     */
    pendingReturnMs: number | null;
    /** The streak that is waiting to be returned, 0 when none is. */
    pendingStreak: number;
}

/**
 * One member's streak standing.
 *
 * Domain rather than feature code: `/profile` and the profile menu both read it, and neither
 * belongs to the streak feature. Keeping it here is what lets `features/streak/` be deleted
 * without touching them.
 */
export async function getStreakSummary(discordId: string, guildId: string, username: string): Promise<StreakSummary> {
    const record = await StreakRepository.findOrCreate(discordId, guildId, username);
    const rank = await StreakRepository.getRank(discordId, guildId);
    const bestRank = await StreakRepository.getBestRank(discordId, guildId);
    // The Streaks plugin's own settings.
    const windows = resolveStreakWindows(await StreakRepository.windows(guildId));

    const nextClaimMs = record.active
        ? Math.max(0, nextClaimAt(record.lastIncrement, windows.claimDays).getTime() - Date.now())
        : 0;
    const expiresInMs = record.active
        ? Math.max(0, streakExpiresAt(record.lastIncrement, windows.expireDays).getTime() - Date.now())
        : null;

    const pendingUntil = record.pendingReturnUntil?.getTime() ?? 0;
    const pendingReturnMs = pendingUntil > Date.now() ? pendingUntil - Date.now() : null;


    return {
        record,
        rank,
        bestRank,
        nextClaimMs,
        expiresInMs,
        pendingReturnMs,
        pendingStreak: pendingReturnMs !== null ? record.lostStreak : 0,
    };
}

/**
 * UTC midnight at which a new claim becomes available.
 *
 * Whole calendar days, not a rolling window from the timestamp: a member who claims at 23:00 can
 * claim again at 00:00, which is what "daily" means to the person doing it.
 */
export function nextClaimAt(lastIncrement: Date, claimDays: number = STREAK_DEFAULTS.claimDays): Date {
    return new Date(utcDayStart(lastIncrement) + Math.max(1, claimDays) * DAY_MS);
}

/** The three tunable windows, with the fallbacks applied. */
export interface StreakWindows {
    claimDays: number;
    expireDays: number;
    returnWindowHours: number;
}

/** Fields this reads. Structural rather than IStreakSettings so callers may pass a plain object. */
interface WindowSource {
    claimDays?: number | null;
    expireDays?: number | null;
    returnWindowHours?: number | null;
}

/**
 * The guild's windows, or the defaults where it has none.
 *
 * One place so a guild with no settings row, or a row written before these fields existed, behaves
 * exactly like the old hard-coded 1/2-day system instead of collapsing to zero. `expireDays` is
 * also forced above `claimDays`: a streak that expired before it could be claimed again would be
 * unwinnable, and clamping here means no caller has to think about it.
 */
export function resolveStreakWindows(settings: WindowSource | null | undefined): StreakWindows {
    const claimDays = Math.max(1, settings?.claimDays ?? STREAK_DEFAULTS.claimDays);
    const expireDays = Math.max(claimDays + 1, settings?.expireDays ?? STREAK_DEFAULTS.expireDays);

    return {
        claimDays,
        expireDays,
        returnWindowHours: Math.max(0, settings?.returnWindowHours ?? STREAK_DEFAULTS.returnWindowHours),
    };
}

/** UTC midnight at which the streak dies if no claim is made by then. */
export function streakExpiresAt(lastIncrement: Date, expireDays: number = STREAK_DEFAULTS.expireDays): Date {
    return new Date(utcDayStart(lastIncrement) + Math.max(2, expireDays) * DAY_MS);
}

export function utcDayStart(date: Date): number {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
