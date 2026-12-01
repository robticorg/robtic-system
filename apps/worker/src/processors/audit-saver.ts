import { AUDIT_GROUPS, ackAudit, ensureAuditGroups, readAuditBatch, type StreamClient } from "@queue";
import { Logger } from "@logger";
import type { AuditEvent } from "@typings/audit-event";
import type { DeletedMessagesDoc } from "@typings/deleted-messages";

const CTX = "audit-saver";
export const AUDIT_SAVE_BATCH = 200;
export const AUDIT_SAVE_WAIT_MS = 2_000;

/** A bulk delete's page (robtic_audit.deleted_pages): the deleted messages, kept as long as the event. */
export interface DeletedPageRow { _id: string; guildId: string; eventId: string; expiresAt: Date; doc: DeletedMessagesDoc }

export interface AuditStore {
    insertMany(docs: AuditEvent[]): Promise<void>;
    /** Upserts by page id (a redelivery writes the same row again). */
    savePages?(rows: DeletedPageRow[]): Promise<void>;
}

/** Takes the pages out of a batch: events keep only `pageId`; each page gets who purged and when from its event. */
export function splitPages(events: AuditEvent[]): { events: AuditEvent[]; pages: DeletedPageRow[] } {
    const pages: DeletedPageRow[] = [];
    const out = events.map((e) => {
        const page = e.extra?.page as DeletedMessagesDoc | undefined;
        if (!page || typeof page !== "object" || typeof page.id !== "string") return e;
        const { page: _drop, ...extra } = e.extra;
        pages.push({ _id: page.id, guildId: e.guildId, eventId: e._id, expiresAt: e.expiresAt, doc: { ...page, by: e.actor ? { id: e.actor.id, name: e.actor.name } : null, at: e.at.toISOString() } });
        return { ...e, extra };
    });
    return { events: out, pages };
}

const isDuplicateOnly = (err: unknown): boolean => {
    const e = err as { code?: number; writeErrors?: { code?: number }[] | { code?: number } };
    const list = Array.isArray(e?.writeErrors) ? e.writeErrors : e?.writeErrors ? [e.writeErrors] : [];
    return list.length > 0 ? list.every((w) => w.code === 11000) : e?.code === 11000;
};

const isTransient = (err: unknown): boolean => /Network|ServerSelection|Timeout|NotWritablePrimary|Interrupted/i.test(String((err as { name?: string })?.name ?? "") + String((err as { message?: string })?.message ?? ""));

/**
 * Saves one batch and returns the stream ids to ack. Every event has a deterministic `_id`, so an event saved before
 * (a redelivery after a crash) fails only with duplicate-key errors — those count as saved. Anything else throws, and
 * nothing is acked: the events stay in the stream for the next try.
 */
export async function saveAuditBatch(batch: { id: string; event: AuditEvent }[], store: AuditStore): Promise<string[]> {
    if (!batch.length) return [];
    const { events, pages } = splitPages(batch.map((b) => b.event));
    // Pages first: an event is never saved pointing at a page that was not. A database that is down retries the batch;
    // any other failure (a page Mongo refuses) loses that page only, never the batch.
    if (pages.length && store.savePages) {
        try {
            await store.savePages(pages);
        } catch (err) {
            if (isTransient(err)) throw err;
            Logger.error(`deleted-messages page(s) not saved, events kept: ${(err as Error).message}`, CTX);
        }
    }
    try {
        await store.insertMany(events);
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
