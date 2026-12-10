

/**
 * In-memory cooldowns, keyed by `command:scope` then user id, holding the timestamp the cooldown
 * expires at.
 *
 * Expiry rather than start time is what makes the sweep below possible: an entry knows on its own
 * when it stops mattering, without the caller having to supply the duration it was created with.
 */
export const cooldowns = new Map<string, Map<string, number>>();

export function scopeKey(commandName: string, scopeId: string): string {
    return `${commandName}:${scopeId}`;
}

/** Sweep every N writes rather than on a timer — the store is only ever touched from command dispatch. */
const SWEEP_EVERY_WRITES = 500;
let writesSinceSweep = 0;

/** Drops expired entries so a busy guild's command history doesn't accumulate for the process lifetime. */
export function sweepExpired(now: number): void {
    for (const [key, timestamps] of cooldowns) {
        for (const [userId, expiresAt] of timestamps) {
            if (expiresAt <= now) timestamps.delete(userId);
        }
        if (timestamps.size === 0) cooldowns.delete(key);
    }
}

export function noteWrite(now: number): void {
    if (++writesSinceSweep < SWEEP_EVERY_WRITES) return;
    writesSinceSweep = 0;
    sweepExpired(now);
}

/**
 * Claims the cooldown slot for this user and command.
 *
 * Returns 0 when the command may run — the cooldown has been started as a side effect — or the
 * whole seconds remaining when it may not. This used to be a separate `isOnCooldown` predicate
 * that also wrote, plus a `getRemainingCooldown` read to build the message: two lookups, and a
 * predicate whose name gave no hint that calling it started a timer.
 */
export function startCooldown(userId: string, commandName: string, cooldownMs: number, scopeId = "dm"): number {
    const key = scopeKey(commandName, scopeId);
    const now = Date.now();

    let timestamps = cooldowns.get(key);
    if (!timestamps) {
        timestamps = new Map<string, number>();
        cooldowns.set(key, timestamps);
    }

    const expiresAt = timestamps.get(userId);
    if (expiresAt !== undefined && now < expiresAt) {
        return Math.ceil((expiresAt - now) / 1000);
    }

    timestamps.set(userId, now + cooldownMs);
    noteWrite(now);
    return 0;
}

/** Rolls back a cooldown started for an attempt that ultimately failed (e.g. the command threw), so the failed attempt isn't charged against the user. */
export function clearCooldown(userId: string, commandName: string, scopeId = "dm"): void {
    const key = scopeKey(commandName, scopeId);
    const timestamps = cooldowns.get(key);
    if (!timestamps) return;

    timestamps.delete(userId);
    if (timestamps.size === 0) cooldowns.delete(key);
}
