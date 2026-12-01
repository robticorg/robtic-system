import { AUDIT_GROUPS, ackAudit, ensureAuditGroups, readAuditBatch, type StreamClient } from "@queue";
import { Logger } from "@logger";
import type { AuditEvent } from "@typings/audit-event";
import type { CopyDoc, DeletedAuthor, DeletedMessagesDoc, PageAuthors, SavedMessage } from "@typings/deleted-messages";
import { buildDeletedPage, copyId } from "@constants";

const CTX = "audit-saver";
export const AUDIT_SAVE_BATCH = 200;
export const AUDIT_SAVE_WAIT_MS = 2_000;

/** A bulk delete's page (robtic_audit.deleted_pages): the deleted messages, kept as long as the event. */
export interface DeletedPageRow { _id: string; guildId: string; eventId: string; expiresAt: Date; doc: DeletedMessagesDoc }

export interface AuditStore {
    insertMany(docs: AuditEvent[]): Promise<void>;
    /** Upserts by page id (a redelivery writes the same row again). */
    savePages?(rows: DeletedPageRow[]): Promise<void>;
    /** The message copies (robtic_audit.message_copies): read to fill a page, removed once it is saved. */
    copies?: { find(ids: string[]): Promise<CopyDoc[]>; remove(ids: string[]): Promise<void> };
    /** Who lost messages, for the bot's Details button (`audit:pa:<pageId>` in Redis, as long as the event). */
    rememberAuthors?(pageId: string, a: PageAuthors, expiresAt: Date): Promise<void>;
}

/** A page's messages back as copies (author included), so the page can be rebuilt with the copies from MongoDB. */
function cachedOf(page: DeletedMessagesDoc): Map<string, SavedMessage> {
    return new Map(page.messages.map((m) => [m.messageId, { ...m, author: (m.authorId && page.users[m.authorId]) || null }] as const));
}

/**
 * Fills each page from the copies in MongoDB (the bot sent what discord.js had in memory and every deleted id). The
 * copies win: they followed edits and reactions. Without a copy store (or when it fails) the bot's page stays as it is.
 */
export async function completePages(events: AuditEvent[], copies: AuditStore["copies"]): Promise<AuditEvent[]> {
    if (!copies) return events;
    const out: AuditEvent[] = [];
    for (const e of events) {
        const page = e.extra?.page as DeletedMessagesDoc | undefined;
        if (!page || typeof page !== "object" || !Array.isArray(page.ids)) { out.push(e); continue; }
        const { ids, ...rest } = page;
        let docs: CopyDoc[] = [];
        try { docs = await copies.find(ids.map((id) => copyId(page.channel.id, id))); } catch (err) { if (isTransient(err)) throw err; }
        const found = new Map(docs.map((d) => [d.msg.messageId, d.msg] as const));
        const { page: full, authors } = buildDeletedPage({
            id: page.id, guild: page.guild, channel: page.channel, deletedIds: ids, copies: found, cached: cachedOf(rest as DeletedMessagesDoc), count: page.count,
        });
        out.push({ ...e, extra: { ...e.extra, page: { ...full, ids }, authors: authors.slice(0, 100), missing: full.missing } });
    }
    return out;
}

/** Takes the pages out of a batch: events keep only `pageId`; each page gets who purged and when from its event. */
export function splitPages(events: AuditEvent[]): { events: AuditEvent[]; pages: DeletedPageRow[] } {
    const pages: DeletedPageRow[] = [];
    const out = events.map((e) => {
        const page = e.extra?.page as DeletedMessagesDoc | undefined;
        if (!page || typeof page !== "object" || typeof page.id !== "string") return e;
        const { page: _drop, ...extra } = e.extra;
        const { ids: _ids, ...doc } = page;
        pages.push({ _id: page.id, guildId: e.guildId, eventId: e._id, expiresAt: e.expiresAt, doc: { ...doc, by: e.actor ? { id: e.actor.id, name: e.actor.name } : null, at: e.at.toISOString() } });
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
    const filled = await completePages(batch.map((b) => b.event), store.copies);
    const { events, pages } = splitPages(filled);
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
    // After saving: the Details button learns who lost messages, and the copies of deleted messages go.
    for (const e of events) {
        const pageId = e.extra?.pageId;
        if (typeof pageId !== "string") continue;
        const row = pages.find((p) => p._id === pageId);
        await store.rememberAuthors?.(pageId, { authors: (e.extra.authors as DeletedAuthor[] | undefined) ?? [], missing: Number(e.extra.missing ?? 0), count: Number(e.extra.count ?? 0) }, e.expiresAt).catch(() => {});
        const ids = (filled.find((f) => f._id === e._id)?.extra.page as DeletedMessagesDoc | undefined)?.ids;
        if (row && ids?.length) await store.copies?.remove(ids.map((id) => copyId(row.doc.channel.id, id))).catch(() => {});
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
