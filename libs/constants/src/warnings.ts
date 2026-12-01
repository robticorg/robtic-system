// Warnings' rules that need no database (Documents/warnings.md): what a warning is worth on a server, the punishment
// level it adds up to, the automatic action at a number of warnings, and how a warning reads in autocomplete.
// The data side is PunishmentRepository (numbers, removal) and PunishConfig (warnPoints, warnSteps).

export const WARN_POINTS_DEFAULT = 5;
export const WARN_POINTS_MAX = 100;
export const WARN_STEPS_MAX = 5;
export const WARN_STEP_COUNT_MAX = 50;

/** Points the other case types add to the punishment level (jails are stored as "ban"/"tempban"). */
const OTHER_POINTS: Record<string, number> = { mute: 10, ban: 20, tempban: 20 };

export type WarnStepAction = "mute" | "timeout" | "jail" | "kick" | "ban";
/** At `count` active warnings, do `action`. `amount`: hours for mute/timeout, days for jail; null for kick and ban. */
export interface WarnStep { count: number; action: WarnStepAction; amount: number | null }

const AMOUNT: Record<WarnStepAction, { min: number; max: number } | null> = {
    mute: { min: 1, max: 28 * 24 },
    timeout: { min: 1, max: 28 * 24 },
    jail: { min: 1, max: 365 },
    kick: null,
    ban: null,
};

/** A server's points per warning: 5 unless it chose otherwise (0 = a warning is only a record), within 0–100. */
export function warnPointsOf(config: { warnPoints?: number | null } | null | undefined): number {
    const v = config?.warnPoints;
    if (typeof v !== "number" || !Number.isFinite(v)) return WARN_POINTS_DEFAULT;
    return Math.min(WARN_POINTS_MAX, Math.max(0, Math.round(v)));
}

/** The punishment level from how many of each case type a member has (not removed), 0–100. */
export function levelPoints(counts: Record<string, number>, warnPoints: number): number {
    let sum = 0;
    for (const [type, n] of Object.entries(counts)) sum += n * (type === "warn" ? warnPoints : OTHER_POINTS[type] ?? 0);
    return Math.min(100, sum);
}

/** What the dashboard saved, made safe: known actions, counts 1–50 (one step each), amounts in range, at most 5, by count. */
export function cleanWarnSteps(raw: unknown): WarnStep[] {
    if (!Array.isArray(raw)) return [];
    const out: WarnStep[] = [];
    for (const r of raw as Partial<WarnStep>[]) {
        if (!r || typeof r !== "object") continue;
        const action = r.action as WarnStepAction;
        if (!(action in AMOUNT)) continue;
        const count = Number(r.count);
        if (!Number.isInteger(count) || count < 1 || count > WARN_STEP_COUNT_MAX || out.some((s) => s.count === count)) continue;
        const range = AMOUNT[action];
        let amount: number | null = null;
        if (range) {
            const a = Number(r.amount);
            if (!Number.isInteger(a) || a < range.min || a > range.max) continue;
            amount = a;
        }
        out.push({ count, action, amount });
    }
    return out.sort((a, b) => a.count - b.count).slice(0, WARN_STEPS_MAX);
}

/** The step to run when a member reaches exactly `count` active warnings, or null. */
export function stepAt(count: number, steps: readonly WarnStep[]): WarnStep | null {
    return steps.find((s) => s.count === count) ?? null;
}

/** A warning's number from "12" or "#12" (prefix command, slash option, autocomplete value). */
export function parseWarnNo(value: string): number | null {
    const m = /^#?(\d{1,9})$/.exec(value.trim());
    const n = m ? Number(m[1]) : 0;
    return n > 0 ? n : null;
}

const ago = (ms: number) => {
    const s = Math.max(0, ms / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
};

/** An autocomplete choice: "#12 · Spam in #general · 3 d ago", its value the number. */
export function warnChoice(w: { warnNo: number; reason: string; createdAt: Date }, now = Date.now()): { name: string; value: string } {
    const head = `#${w.warnNo} · `;
    const tail = ` · ${ago(now - w.createdAt.getTime())}`;
    const room = 100 - head.length - tail.length;
    const reason = w.reason.length > room ? `${w.reason.slice(0, Math.max(0, room - 1))}…` : w.reason;
    return { name: `${head}${reason}${tail}`, value: String(w.warnNo) };
}
