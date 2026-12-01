/**
 * One saved server event: the same shape in the Redis stream (`audit:events`) and in `robtic_audit.events`.
 * Keys are stable strings, so the AI and the future security layer can rely on them.
 */
export type AuditCategory =
    | "channels" | "threads" | "roles" | "members" | "moderation" | "messages" | "voice"
    | "invites" | "server" | "expressions" | "events" | "automod" | "tempvoice" | "other" | "robtic";

export interface AuditActor { id: string; name: string; isBot: boolean }
export interface AuditTarget { type: string; id: string; name: string }
export interface AuditChange { key: string; before: unknown; after: unknown }

export interface AuditEvent {
    /** Deterministic, so a redelivered event never makes a second document. */
    _id: string;
    guildId: string;
    bot: "system";
    category: AuditCategory;
    event: string;
    at: Date;
    expiresAt: Date;
    actor: AuditActor | null;
    target: AuditTarget | null;
    /** Where it happened (messages, voice). */
    channelId: string | null;
    changes: AuditChange[];
    reason: string | null;
    auditEntryId: string | null;
    source: "audit" | "gateway" | "both";
    extra: Record<string, unknown>;
}
