import { auditEventDef, auditEventId, auditExpiry, capExtra } from "@constants";
import type { AuditEvent } from "@typings/audit-event";

/**
 * One half of an event, before merging: what a gateway event or an audit-log entry said about an action.
 * `matchKey` pairs the two halves; the mapper that builds the part decides it (usually `<guild>:<event>:<targetId>`).
 */
export type AuditPart = Omit<AuditEvent, "_id" | "expiresAt" | "bot" | "category" | "source"> & {
    matchKey: string;
    /** A looser key, tried when nothing waits under `matchKey` (a deleted message the bot never had: author unknown). */
    fallbackKey?: string;
};

/** The 8 KB cap, except a bulk delete's page: the worker saves that in its own collection, never in the event. */
function capped(extra: Record<string, unknown>): Record<string, unknown> {
    const { page, ...rest } = extra;
    return page ? { ...capExtra(rest), page } : capExtra(rest);
}

type Kind = "gateway" | "audit";
interface Waiting { kind: Kind; part: AuditPart; timer: unknown }

export interface Correlator {
    gateway(p: AuditPart): void;
    audit(p: AuditPart): void;
    /** Emits everything still waiting (shutdown). */
    flushAll(): void;
}

/**
 * Most actions reach the bot twice, in either order: as a gateway event (what changed) and as an audit-log entry (who
 * did it, why). The first half waits up to `windowMs` for the other; then they are merged into one event. A half whose
 * partner never comes (no View Audit Log permission, a self-action) is emitted alone. Events only one side ever sends
 * (catalogue source "G" or "A") are emitted at once.
 */
export function createCorrelator(opts: {
    windowMs: number;
    emit: (e: AuditEvent) => void;
    now?: () => number;
    schedule?: (fn: () => void, ms: number) => unknown;
    cancel?: (handle: unknown) => void;
}): Correlator {
    const schedule = opts.schedule ?? ((fn, ms) => { const t = setTimeout(fn, ms); (t as { unref?: () => void }).unref?.(); return t; });
    const cancel = opts.cancel ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
    const waiting = new Map<string, Waiting>();

    const finish = (gateway: AuditPart | null, audit: AuditPart | null) => {
        const g = gateway ?? audit!;
        const def = auditEventDef(g.event);
        if (!def) return;
        const at = gateway && audit ? new Date(Math.min(gateway.at.getTime(), audit.at.getTime())) : g.at;
        const auditEntryId = audit?.auditEntryId ?? gateway?.auditEntryId ?? null;
        const target = gateway?.target ?? audit?.target ?? null;
        const e: AuditEvent = {
            _id: auditEventId({ guildId: g.guildId, event: g.event, auditEntryId, target, at }),
            guildId: g.guildId,
            bot: "system",
            category: def.category,
            event: g.event,
            at,
            expiresAt: auditExpiry(def.category, at),
            actor: audit?.actor ?? gateway?.actor ?? null,
            target,
            channelId: gateway?.channelId ?? audit?.channelId ?? null,
            changes: gateway?.changes.length ? gateway.changes : audit?.changes ?? [],
            reason: audit?.reason ?? gateway?.reason ?? null,
            auditEntryId,
            source: gateway && audit ? "both" : gateway ? "gateway" : "audit",
            extra: capped({ ...(audit?.extra ?? {}), ...(gateway?.extra ?? {}) }),
        };
        opts.emit(e);
    };

    const take = (kind: Kind, p: AuditPart) => {
        const def = auditEventDef(p.event);
        if (!def) return;
        // Only one side ever sends this event: nothing to wait for.
        if (def.source !== "AG") return kind === "gateway" ? finish(p, null) : finish(null, p);

        const other = waiting.get(p.matchKey);
        if (other && other.kind !== kind) {
            cancel(other.timer);
            waiting.delete(p.matchKey);
            return kind === "gateway" ? finish(p, other.part) : finish(other.part, p);
        }
        if (!other && p.fallbackKey) {
            const loose = [...waiting].find(([, w]) => w.kind !== kind && w.part.fallbackKey === p.fallbackKey);
            if (loose) {
                cancel(loose[1].timer);
                waiting.delete(loose[0]);
                return kind === "gateway" ? finish(p, loose[1].part) : finish(loose[1].part, p);
            }
        }
        if (other) {
            // A second half of the same kind: the first one won't get a partner now.
            cancel(other.timer);
            waiting.delete(p.matchKey);
            other.kind === "gateway" ? finish(other.part, null) : finish(null, other.part);
        }
        const timer = schedule(() => {
            if (waiting.get(p.matchKey)?.part !== p) return;
            waiting.delete(p.matchKey);
            kind === "gateway" ? finish(p, null) : finish(null, p);
        }, opts.windowMs);
        waiting.set(p.matchKey, { kind, part: p, timer });
    };

    return {
        gateway: (p) => take("gateway", p),
        audit: (p) => take("audit", p),
        flushAll() {
            for (const [key, w] of [...waiting]) {
                cancel(w.timer);
                waiting.delete(key);
                w.kind === "gateway" ? finish(w.part, null) : finish(null, w.part);
            }
        },
    };
}
