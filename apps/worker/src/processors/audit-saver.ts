import { AUDIT_GROUPS, ackAudit, ensureAuditGroups, readAuditBatch, type StreamClient } from "@queue";
import { Logger } from "@logger";
import type { AuditEvent } from "@typings/audit-event";

const CTX = "audit-saver";
export const AUDIT_SAVE_BATCH = 200;
export const AUDIT_SAVE_WAIT_MS = 2_000;

export interface AuditStore { insertMany(docs: AuditEvent[]): Promise<void> }

const isDuplicateOnly = (err: unknown): boolean => {
    const e = err as { code?: number; writeErrors?: { code?: number }[] | { code?: number } };
    const list = Array.isArray(e?.writeErrors) ? e.writeErrors : e?.writeErrors ? [e.writeErrors] : [];
    return list.length > 0 ? list.every((w) => w.code === 11000) : e?.code === 11000;
};

/**
 * Saves one batch and returns the stream ids to ack. Every event has a deterministic `_id`, so an event saved before
 * (a redelivery after a crash) fails only with duplicate-key errors — those count as saved. Anything else throws, and
 * nothing is acked: the events stay in the stream for the next try.
 */
export async function saveAuditBatch(batch: { id: string; event: AuditEvent }[], store: AuditStore): Promise<string[]> {
    if (!batch.length) return [];
    try {
        await store.insertMany(batch.map((b) => b.event));
    } catch (err) {
        if (!isDuplicateOnly(err)) throw err;
    }
    return batch.map((b) => b.id);
}

/** Reads the `saver` group forever: up to 200 events or 2 s, one insert, then ack. Backs off while Mongo is down. */
export function startAuditSaver(client: StreamClient, store: AuditStore, consumer: string): { stop(): Promise<void> } {
    let running = true;
    let backoff = 1_000;
    const loop = (async () => {
        await ensureAuditGroups(client);
        while (running) {
            try {
                const batch = await readAuditBatch(client, AUDIT_GROUPS.saver, consumer, AUDIT_SAVE_BATCH, AUDIT_SAVE_WAIT_MS);
                const ids = await saveAuditBatch(batch, store);
                await ackAudit(client, AUDIT_GROUPS.saver, ids);
                if (ids.length) Logger.debug(`saved ${ids.length} audit events`, CTX);
                backoff = 1_000;
            } catch (err) {
                Logger.warn(`audit save failed, retrying in ${backoff / 1000}s: ${(err as Error).message}`, CTX);
                await new Promise((r) => setTimeout(r, backoff));
                backoff = Math.min(backoff * 2, 30_000);
            }
        }
    })();
    return { async stop() { running = false; await loop.catch(() => {}); } };
}

/**
 * Connects, retrying with backoff (1 s, 2 s, 4 s … up to a minute) until it works: a database that is down when the
 * worker starts must not leave the saver off for good while events pile up in the stream.
 */
export async function connectWithRetry<T>(connect: () => Promise<T>, opts: { sleep?: (ms: number) => Promise<void>; onError?: (err: unknown, waitMs: number) => void } = {}): Promise<T> {
    const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
    let wait = 1_000;
    for (;;) {
        try {
            return await connect();
        } catch (err) {
            opts.onError?.(err, wait);
            await sleep(wait);
            wait = Math.min(wait * 2, 60_000);
        }
    }
}
