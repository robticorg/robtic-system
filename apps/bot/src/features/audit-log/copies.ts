import { createCopyProducer, getRedis, isRedisConfigured, streamClient, type CopyProducer } from "@queue";
import type { CopyOp } from "@typings/deleted-messages";

/**
 * The bot's end of the message copies: each op goes down the `msg:copies` stream to the worker, which keeps the copies
 * in MongoDB. Never throws, never waits (a Redis outage only holds ops in memory for a while).
 */
let producer: CopyProducer | null = null;

export function sendCopy(op: CopyOp): void {
    if (!isRedisConfigured()) return;
    try {
        producer ??= createCopyProducer(streamClient(getRedis()));
        producer.append(op);
    } catch {
        /* a copy less, never a broken event */
    }
}

export async function flushCopies(): Promise<void> {
    await producer?.flush().catch(() => {});
}
