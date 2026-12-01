import type { CopyOp } from "@typings/deleted-messages";
import type { StreamClient } from "./audit-stream";

/**
 * The bulk delete log's message copies on their way to MongoDB. The bot appends one op per message event (saved,
 * edited, reacted, deleted) and never waits; one worker (the holder of `msg:copier:lock`) applies them in order to
 * robtic_audit.message_copies. Redis keeps nothing here but the stream itself, trimmed to COPY_STREAM_MAXLEN.
 */
export const COPY_STREAM = "msg:copies";
export const COPY_GROUP = "copier";
/** About 50k ops (~100 MB at most): plenty while the worker keeps up, a cap if it is down for long. */
export const COPY_STREAM_MAXLEN = 50_000;
export const COPY_LOCK = { key: "msg:copier:lock", ttlMs: 15_000, renewMs: 5_000 } as const;

export interface CopyProducer {
    /** Queues one op. Never throws and never waits; while Redis is down ops wait in memory (oldest dropped past maxBuffer). */
    append(op: CopyOp): void;
    flush(): Promise<void>;
    buffered(): number;
}

export function createCopyProducer(client: StreamClient, opts: { maxBuffer?: number; retryMs?: number } = {}): CopyProducer {
    const maxBuffer = opts.maxBuffer ?? 5_000;
    const retryMs = opts.retryMs ?? 2_000;
    const buffer: CopyOp[] = [];
    let draining: Promise<void> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const write = async () => {
        while (buffer.length) {
            try {
                await client.xadd(COPY_STREAM, "MAXLEN", "~", COPY_STREAM_MAXLEN, "*", "data", JSON.stringify(buffer[0]));
            } catch {
                if (!timer) {
                    timer = setTimeout(() => { timer = null; void drain(); }, retryMs);
                    (timer as { unref?: () => void }).unref?.();
                }
                return;
            }
            buffer.shift();
        }
    };
    const drain = (): Promise<void> => {
        if (draining) return draining;
        const run = write().finally(() => { if (draining === run) draining = null; });
        draining = run;
        return run;
    };
    return {
        append(op) {
            buffer.push(op);
            if (buffer.length > maxBuffer) buffer.splice(0, buffer.length - maxBuffer);
            void drain();
        },
        async flush() {
            while (draining) await draining;
            await drain();
        },
        buffered: () => buffer.length,
    };
}

export async function ensureCopyGroup(client: StreamClient): Promise<void> {
    try {
        await client.xgroup("CREATE", COPY_STREAM, COPY_GROUP, "0", "MKSTREAM");
    } catch (err) {
        if (!String((err as Error)?.message ?? err).includes("BUSYGROUP")) throw err;
    }
}

type RawEntry = [id: string, fields: string[] | null];

/** The next ops (a dead holder's unacked ones first), oldest first; unreadable entries come back in `bad` to ack. */
export async function readCopyBatch(client: StreamClient, consumer: string, count: number, blockMs: number): Promise<{ ids: string[]; ops: CopyOp[] }> {
    const parse = (entries: RawEntry[]) => {
        const ids: string[] = [];
        const ops: CopyOp[] = [];
        for (const [id, fields] of entries) {
            ids.push(id);
            const i = fields ? fields.indexOf("data") : -1;
            if (!fields || i < 0) continue;
            try { ops.push(JSON.parse(fields[i + 1]!) as CopyOp); } catch { /* skipped, still acked */ }
        }
        return { ids, ops };
    };
    const claimed = (await client.xautoclaim(COPY_STREAM, COPY_GROUP, consumer, 30_000, "0-0", "COUNT", count)) as [string, RawEntry[]] | null;
    if (claimed?.[1]?.length) return parse(claimed[1]);
    const res = (await client.xreadgroup("GROUP", COPY_GROUP, consumer, "COUNT", count, "BLOCK", blockMs, "STREAMS", COPY_STREAM, ">")) as [string, RawEntry[]][] | null;
    return res?.[0]?.[1] ? parse(res[0][1]) : { ids: [], ops: [] };
}

export async function ackCopies(client: StreamClient, ids: string[]): Promise<void> {
    if (ids.length) await client.xack(COPY_STREAM, COPY_GROUP, ...ids);
}

/** Takes or renews the copier lock (one worker applies copies, so ops on one message never race). */
export interface LockRedis { eval(script: string, keys: number, ...args: (string | number)[]): Promise<unknown> }
const TAKE = `
local cur = redis.call('GET', KEYS[1])
if cur == ARGV[1] then redis.call('PEXPIRE', KEYS[1], ARGV[2]) return 1 end
if not cur then redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2]) return 1 end
return 0
`;
export async function holdCopierLock(redis: LockRedis, holder: string): Promise<boolean> {
    return Number(await redis.eval(TAKE, 1, COPY_LOCK.key, holder, COPY_LOCK.ttlMs)) === 1;
}
