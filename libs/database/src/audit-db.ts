import mongoose from "mongoose";
import type { AuditEvent } from "@typings/audit-event";
import type { CopyDoc } from "@typings/deleted-messages";

/**
 * The audit log's own database, `robtic_audit` (its own login, separate from the bot's main database). One collection,
 * `events`; each document expires on its own at `expiresAt` (30 days, messages 90).
 */
export const AUDIT_DB = "robtic_audit";
export const AUDIT_COLLECTION = "events";
/** Bulk deletes' pages (the deleted messages), by page id; each expires with its event. */
export const AUDIT_PAGES_COLLECTION = "deleted_pages";

export const AUDIT_INDEXES: { key: Record<string, 1 | -1>; name: string; expireAfterSeconds?: number }[] = [
    { key: { expiresAt: 1 }, name: "expiry", expireAfterSeconds: 0 },
    { key: { guildId: 1, at: -1 }, name: "guild_time" },
    { key: { guildId: 1, category: 1, event: 1, at: -1 }, name: "guild_event_time" },
    { key: { guildId: 1, "actor.id": 1, at: -1 }, name: "guild_actor_time" },
    { key: { guildId: 1, "target.id": 1, at: -1 }, name: "guild_target_time" },
];

let connection: mongoose.Connection | null = null;

/** The pages collection (call after connectAuditDb); makes its expiry index once. */
export async function auditPagesCollection(): Promise<mongoose.mongo.Collection<{ _id: string; guildId: string; expiresAt: Date }>> {
    if (!connection) throw new Error("Audit database not connected");
    const col = connection.collection<{ _id: string; guildId: string; expiresAt: Date }>(AUDIT_PAGES_COLLECTION);
    // The expiry index matters (pages leave after 90 days); a login that can't make it still saves pages.
    await col.createIndexes([{ key: { expiresAt: 1 }, name: "expiry", expireAfterSeconds: 0 }, { key: { guildId: 1 }, name: "guild" }])
        .catch((err: Error) => console.error(`[audit-db] deleted_pages indexes not created: ${err.message}`));
    return col as unknown as mongoose.mongo.Collection<{ _id: string; guildId: string; expiresAt: Date }>;
}

/** The bulk delete log's message copies, by `<channel>:<message>`; each expires 3 days after it was sent. */
export const AUDIT_COPIES_COLLECTION = "message_copies";

export async function messageCopiesCollection(): Promise<mongoose.mongo.Collection<CopyDoc>> {
    if (!connection) throw new Error("Audit database not connected");
    const col = connection.collection<CopyDoc>(AUDIT_COPIES_COLLECTION);
    await col.createIndexes([{ key: { expiresAt: 1 }, name: "expiry", expireAfterSeconds: 0 }])
        .catch((err: Error) => console.error(`[audit-db] message_copies index not created: ${err.message}`));
    return col as unknown as mongoose.mongo.Collection<CopyDoc>;
}

/** Connects once (its own pool) and makes sure the indexes exist. */
export async function connectAuditDb(uri: string): Promise<mongoose.mongo.Collection<AuditEvent>> {
    connection ??= await mongoose.createConnection(uri, { dbName: AUDIT_DB, serverSelectionTimeoutMS: 15_000 }).asPromise();
    const col = connection.collection<AuditEvent>(AUDIT_COLLECTION);
    await col.createIndexes(AUDIT_INDEXES);
    return col as unknown as mongoose.mongo.Collection<AuditEvent>;
}

export async function closeAuditDb(): Promise<void> {
    await connection?.close();
    connection = null;
}
