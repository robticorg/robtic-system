import type { AuditEvent } from "@typings/audit-event";

/**
 * Keeps a raid or a bulk action from flooding a log channel (and Discord's rate limit): per channel and event, the first
 * `limit` events in `windowMs` are sent one by one (`push` returns true); the rest are held (`push` returns false) and
 * sent as one summary when the window ends.
 */
export function createBurstMerger(opts: {
    limit: number;
    windowMs: number;
    sendSummary: (channelId: string, events: AuditEvent[]) => void | Promise<void>;
    now?: () => number;
    schedule?: (fn: () => void, ms: number) => void;
}): { push(channelId: string, e: AuditEvent): boolean } {
    const now = opts.now ?? Date.now;
    const schedule = opts.schedule ?? ((fn, ms) => { const t = setTimeout(fn, ms); (t as { unref?: () => void }).unref?.(); });
    const windows = new Map<string, { start: number; sent: number; held: AuditEvent[] }>();

    return {
        push(channelId, e) {
            // A purge always gets its own message: its Details button is the way to the deleted messages.
            if (e.event === "message_bulk_delete") return true;
            const key = `${channelId}:${e.event}`;
            let w = windows.get(key);
            if (!w || now() - w.start >= opts.windowMs) {
                const fresh = { start: now(), sent: 0, held: [] as AuditEvent[] };
                windows.set(key, fresh);
                schedule(() => {
                    if (windows.get(key) === fresh) windows.delete(key);
                    if (fresh.held.length) void opts.sendSummary(channelId, fresh.held);
                }, opts.windowMs);
                w = fresh;
            }
            if (w.sent < opts.limit) {
                w.sent++;
                return true;
            }
            w.held.push(e);
            return false;
        },
    };
}
