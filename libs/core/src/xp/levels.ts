import { XP_CONFIG } from "@constants";

/** XP cost of going from level-1 to level (level 1 = levelBaseXP, each level after costs levelGrowthRate times more). */
export function xpIncrementForLevel(level: number): number {
    return Math.round(XP_CONFIG.levelBaseXP * Math.pow(XP_CONFIG.levelGrowthRate, level - 1));
}

/** Cumulative XP required to reach `level` from 0. */
export function xpForLevel(level: number): number {
    let total = 0;
    for (let i = 1; i <= level; i++) total += xpIncrementForLevel(i);
    return total;
}

/** The level a total of XP reaches. */
export function calculateLevel(totalXP: number): number {
    let level = 0;
    let cumulative = 0;
    while (true) {
        const next = cumulative + xpIncrementForLevel(level + 1);
        if (next > totalXP) return level;
        cumulative = next;
        level++;
    }
}

/**
 * Message and voice are two separate levels, each on the same XP curve: message XP only ever
 * raises the message level, voice XP only the voice level. Everything here is pure, so the rules
 * are testable without a database.
 */

export type XpKind = "message" | "voice";

export interface MemberLevels {
    messageLevel: number;
    voiceLevel: number;
}

/** What a level-reward role asks for. `null` = not required; at least one is set. */
export interface LevelRequirement {
    messageLevel: number | null;
    voiceLevel: number | null;
}

/** A level, and how far into the next one `xp` is — what `/level` and `/profile` draw. */
export function levelProgress(xp: number): { level: number; progress: number; needed: number } {
    const safe = Math.max(0, xp);
    const level = calculateLevel(safe);
    const floor = xpForLevel(level);
    return { level, progress: safe - floor, needed: xpForLevel(level + 1) - floor };
}

/** Whether a requirement names any level at all — an entry with neither is never valid. */
export function hasAnyRequirement(req: LevelRequirement): boolean {
    return (req.messageLevel ?? 0) > 0 || (req.voiceLevel ?? 0) > 0;
}

/** True when every level the role requires is met. A requirement naming no level qualifies nobody. */
export function qualifiesForLevelReward(req: LevelRequirement, levels: MemberLevels): boolean {
    if (!hasAnyRequirement(req)) return false;
    // `!(a >= b)` rather than `a < b`: a NaN level must fail, and every comparison with NaN is false.
    if (req.messageLevel && !(levels.messageLevel >= req.messageLevel)) return false;
    if (req.voiceLevel && !(levels.voiceLevel >= req.voiceLevel)) return false;
    return true;
}


