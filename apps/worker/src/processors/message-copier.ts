import { ackCopies, ensureCopyGroup, holdCopierLock, readCopyBatch, COPY_LOCK, type LockRedis, type StreamClient } from "@queue";
import { applyCopyOps, copyIdsOf } from "@constants";
import { Logger } from "@logger";
import type { CopyDoc, CopyOp } from "@typings/deleted-messages";

const CTX = "message-copier";
export const COPY_BATCH = 500;
export const COPY_WAIT_MS = 2_000;

/** robtic_audit.message_copies, as the copier uses it. */
export interface CopyStore {
    find(ids: string[]): Promise<CopyDoc[]>;
    write(upserts: CopyDoc[], deletes: string[]): Promise<void>;
}

/** Applies one batch of ops: reads the copies they change, applies them in order, writes once. */
export async function applyCopyBatch(ops: CopyOp[], store: CopyStore, now = Date.now()): Promise<{ upserts: number; deletes: number }> {
    if (!ops.length) return { upserts: 0, deletes: 0 };
    const need = copyIdsOf(ops);
    const existing = new Map((need.length ? await store.find(need) : []).map((d) => [d._id, d] as const));
    const { upserts, deletes } = applyCopyOps(existing, ops, now);
    if (upserts.length || deletes.length) await store.write(upserts, deletes);
    return { upserts: upserts.length, deletes: deletes.length };
}

/**
 * Runs in every worker, but only the holder of `msg:copier:lock` reads the stream, so ops on one message are applied in
 * the order they happened. The other worker takes over within ~15 s if the holder dies. Backs off while Mongo is down
 * (nothing is acked, the ops wait in the stream).
 */
export function startMessageCopier(client: StreamClient, redis: LockRedis, store: CopyStore, holder: string): { stop(): Promise<void> } {
    let running = true;
    let backoff = 1_000;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const loop = (async () => {
        await ensureCopyGroup(client).catch(() => {});
        let lockedUntil = 0;
        while (running) {
            try {
                if (Date.now() >= lockedUntil - (COPY_LOCK.ttlMs - COPY_LOCK.renewMs)) {
                    if (!(await holdCopierLock(redis, holder))) { await sleep(COPY_LOCK.renewMs); continue; }
                    lockedUntil = Date.now() + COPY_LOCK.ttlMs;
                }
                const { ids, ops } = await readCopyBatch(client, holder, COPY_BATCH, COPY_WAIT_MS);
                await applyCopyBatch(ops, store);
                await ackCopies(client, ids);
                backoff = 1_000;
            } catch (err) {
                Logger.warn(`message copies not saved, retrying in ${backoff / 1000}s: ${(err as Error).message}`, CTX);
                await sleep(backoff);
                backoff = Math.min(backoff * 2, 30_000);
            }
        }
    })();
    return { async stop() { running = false; await loop.catch(() => {}); } };
}
