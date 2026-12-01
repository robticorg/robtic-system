import type { Redis } from "ioredis";
import type { AuditEvent } from "@typings/audit-event";

/**
 * The events behind posted Details buttons, in Redis for as long as the audit log keeps them (30 days, messages 90).
 * A click reads the event back by the id in the button, so the details never depend on the message text.
 */
const KEY = (id: string) => `audit:d:${id}`;

export async function rememberAuditEvent(redis: Pick<Redis, "set">, e: AuditEvent): Promise<void> {
    const ttl = Math.max(60, Math.floor((e.expiresAt.getTime() - Date.now()) / 1000));
    // A bulk delete's messages live on its page (admins only), never in this copy.
    const { page: _page, messages: _messages, ...extra } = e.extra;
    await redis.set(KEY(e._id), JSON.stringify(e.event === "message_bulk_delete" ? { ...e, extra } : e), "EX", ttl);
}

export async function recallAuditEvent(redis: Pick<Redis, "get">, id: string): Promise<AuditEvent | null> {
    const raw = await redis.get(KEY(id));
    if (!raw) return null;
    try {
        const e = JSON.parse(raw) as AuditEvent;
        e.at = new Date(e.at);
        e.expiresAt = new Date(e.expiresAt);
        return e;
    } catch {
        return null;
    }
}
