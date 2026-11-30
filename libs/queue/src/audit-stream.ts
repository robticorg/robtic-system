import type { Redis } from "ioredis";
import type { AuditEvent } from "@typings/audit-event";

/**
 * The audit log's Redis stream. The bot appends every finished server event once; each consumer group reads its own
 * copy at its own pace — `saver` (worker → robtic_audit), `poster` (bot → log channels), and later `security`. One group
 * being slow or down never holds up another, and each resumes where it stopped.
 */
export const AUDIT_STREAM = "audit:events";
export const AUDIT_GROUPS = { saver: "saver", poster: "poster" } as const;
export type AuditGroup = (typeof AUDIT_GROUPS)[keyof typeof AUDIT_GROUPS];

/** Roughly how many events the stream keeps (older ones are trimmed once every group has had them, in practice). */
export const AUDIT_STREAM_MAXLEN = 200_000;
/** An event read but not acked for this long belongs to a dead consumer and is taken over. */
export const AUDIT_RECLAIM_IDLE_MS = 60_000;

type Arg = string | number;
/** The stream commands used here. `streamClient(redis)` adapts an ioredis client; checks use an in-memory fake. */
export interface StreamClient {
    xadd(...args: Arg[]): Promise<unknown>;
    xgroup(...args: Arg[]): Promise<unknown>;
    xreadgroup(...args: Arg[]): Promise<unknown>;
    xack(...args: Arg[]): Promise<unknown>;
    xautoclaim(...args: Arg[]): Promise<unknown>;
}

export function streamClient(redis: Redis): StreamClient {
    const run = (cmd: string) => (...args: Arg[]) => redis.call(cmd, ...args);
    return { xadd: run("XADD"), xgroup: run("XGROUP"), xreadgroup: run("XREADGROUP"), xack: run("XACK"), xautoclaim: run("XAUTOCLAIM") };
}

export interface AuditProducer {
    /** Queues one event. Never throws and never waits: a Redis outage only grows the in-memory buffer. */
    append(e: AuditEvent): void;
    /** Writes whatever is buffered now (used on shutdown and in checks). */
    flush(): Promise<void>;
    buffered(): number;
    stop(): void;
}

/**
 * Appends events in order. While Redis is unreachable, events wait in memory (up to `maxBuffer`, oldest dropped first;
 * `onDrop` is called once per outage) and are retried every `retryMs`.
 */
export function createAuditProducer(client: StreamClient, opts: { maxBuffer?: number; retryMs?: number; onDrop?: () => void } = {}): AuditProducer {
    const maxBuffer = opts.maxBuffer ?? 10_000;
    const retryMs = opts.retryMs ?? 1_000;
    const buffer: AuditEvent[] = [];
    let draining: Promise<void> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let dropReported = false;
    let stopped = false;

    const retryLater = () => {
        if (timer || stopped) return;
        timer = setTimeout(() => { timer = null; void drain(); }, retryMs);
        (timer as { unref?: () => void }).unref?.();
    };

    const write = async () => {
        while (buffer.length) {
            try {
                await client.xadd(AUDIT_STREAM, "MAXLEN", "~", AUDIT_STREAM_MAXLEN, "*", "data", JSON.stringify(buffer[0]));
            } catch {
                retryLater();
                return;
            }
            buffer.shift();
            dropReported = false;
        }
    };

    const drain = (): Promise<void> => {
        if (draining) return draining;
        const run = write().finally(() => { if (draining === run) draining = null; });
        draining = run;
        return run;
    };

    return {
        append(e) {
            buffer.push(e);
            if (buffer.length > maxBuffer) {
                buffer.splice(0, buffer.length - maxBuffer);
                if (!dropReported) { dropReported = true; opts.onDrop?.(); }
            }
            void drain();
        },
        async flush() {
            while (draining) await draining;
            await drain();
        },
        buffered: () => buffer.length,
        stop() {
            stopped = true;
            if (timer) clearTimeout(timer);
            timer = null;
        },
    };
}

/** Creates the consumer groups (from the start of the stream, so nothing written before is missed). Safe to repeat. */
export async function ensureAuditGroups(client: StreamClient, groups: string[] = Object.values(AUDIT_GROUPS)): Promise<void> {
    for (const group of groups) {
        try {
            await client.xgroup("CREATE", AUDIT_STREAM, group, "0", "MKSTREAM");
        } catch (err) {
            if (!String((err as Error)?.message ?? err).includes("BUSYGROUP")) throw err;
        }
    }
}

type RawEntry = [id: string, fields: string[] | null];

function parse(entries: RawEntry[], bad: string[]): { id: string; event: AuditEvent }[] {
    const out: { id: string; event: AuditEvent }[] = [];
    for (const [id, fields] of entries) {
        const i = fields ? fields.indexOf("data") : -1;
        if (!fields || i < 0) { bad.push(id); continue; }
        try {
            const e = JSON.parse(fields[i + 1]!) as AuditEvent;
            e.at = new Date(e.at);
            e.expiresAt = new Date(e.expiresAt);
            out.push({ id, event: e });
        } catch {
            bad.push(id);
        }
    }
    return out;
}

/**
 * The next events for a group: first anything a dead consumer left unacked for over a minute, then new ones (waiting up
 * to `blockMs`). Ack with `ackAudit` once handled.
 */
export async function readAuditBatch(client: StreamClient, group: string, consumer: string, count: number, blockMs: number): Promise<{ id: string; event: AuditEvent }[]> {
    // Entries that can't be read (trimmed or malformed) are acked straight away, so they never block the group.
    const bad: string[] = [];
    const claimed = (await client.xautoclaim(AUDIT_STREAM, group, consumer, AUDIT_RECLAIM_IDLE_MS, "0-0", "COUNT", count)) as [string, RawEntry[]] | null;
    if (claimed?.[1]?.length) {
        const got = parse(claimed[1], bad);
        await ackAudit(client, group, bad);
        if (got.length) return got;
    }
    const res = (await client.xreadgroup("GROUP", group, consumer, "COUNT", count, "BLOCK", blockMs, "STREAMS", AUDIT_STREAM, ">")) as [string, RawEntry[]][] | null;
    const got = res?.[0]?.[1] ? parse(res[0][1], bad) : [];
    await ackAudit(client, group, bad);
    return got;
}

export async function ackAudit(client: StreamClient, group: string, ids: string[]): Promise<void> {
    if (ids.length) await client.xack(AUDIT_STREAM, group, ...ids);
}
