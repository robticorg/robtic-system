import { createAuditProducer, getRedis, isRedisConfigured, streamClient, type AuditProducer } from "@queue";
import { Logger } from "@logger";
import type { AuditEvent } from "@typings/audit-event";
import { attribution } from "./attribution";
import { createCorrelator, type AuditPart, type Correlator } from "./correlator";

/**
 * The audit log's collector: every listener in `events/audit-log` hands its parts here; the correlator merges gateway
 * events with audit-log entries and the producer appends each finished event to the Redis stream. It runs whether or not
 * a server has Logs turned on — saving never depends on settings. Only the Gateway that holds the lock is logged in at
 * all, so there are never two producers.
 */
const CTX = "AuditLog";
export const AUDIT_CORRELATION_WINDOW_MS = 3_000;

let producer: AuditProducer | null = null;
let botId: string | null = null;

/** The bot's own user id (set once logged in): its actions done for a command are credited to that command's user. */
export function setAuditBotId(id: string | null | undefined): void {
    botId = id ?? null;
}
let correlator: Correlator | null = null;
const listeners = new Set<(e: AuditEvent) => void>();

function start(): Correlator {
    if (correlator) return correlator;
    if (isRedisConfigured()) {
        producer = createAuditProducer(streamClient(getRedis()), {
            onDrop: () => Logger.error("Audit log: Redis has been unreachable too long, oldest buffered events were dropped", CTX),
        });
    } else {
        Logger.warn("Audit log: REDIS_URL is not set — server events are not saved", CTX);
    }
    correlator = createCorrelator({
        windowMs: AUDIT_CORRELATION_WINDOW_MS,
        emit: (raw) => {
            const e = attribution.apply(raw, botId);
            producer?.append(e);
            for (const fn of listeners) {
                try { fn(e); } catch (err) { Logger.error(`Audit log listener failed: ${String(err)}`, CTX); }
            }
        },
    });
    return correlator;
}

type Parts = AuditPart | AuditPart[] | null | undefined;

/**
 * A gateway event's part (or parts), or a function making them. Pass the function, so a mapper that throws on an odd
 * partial is caught here too. Never throws: logging must never break the event it describes.
 */
export function collectGateway(parts: Parts | (() => Parts)): void {
    try {
        const c = start();
        const list = typeof parts === "function" ? parts() : parts;
        for (const p of [list ?? []].flat()) if (p.guildId) c.gateway(p);
    } catch (err) {
        Logger.error(`Audit log: could not collect an event: ${String(err)}`, CTX);
    }
}

/** An audit-log entry's parts (or a function making them). */
export function collectAudit(parts: AuditPart[] | (() => AuditPart[])): void {
    try {
        const c = start();
        for (const p of typeof parts === "function" ? parts() : parts) c.audit(p);
    } catch (err) {
        Logger.error(`Audit log: could not collect an audit entry: ${String(err)}`, CTX);
    }
}

/** In-process subscribers to finished events (the security bridge). */
export function onAuditEvent(fn: (e: AuditEvent) => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

/** Shutdown: emit what is still waiting for its other half and write the buffer. */
export async function flushAuditLog(): Promise<void> {
    correlator?.flushAll();
    await producer?.flush();
}
