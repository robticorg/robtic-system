import mongoose from "mongoose";
import type { AuditEvent } from "@typings/audit-event";

/**
 * The audit log's own database, `robtic_audit` (its own login, separate from the bot's main database). One collection,
 * `events`; each document expires on its own at `expiresAt` (30 days, messages 90).
 */
export const AUDIT_DB = "robtic_audit";
export const AUDIT_COLLECTION = "events";

export const AUDIT_INDEXES: { key: Record<string, 1 | -1>; name: string; expireAfterSeconds?: number }[] = [
    { key: { expiresAt: 1 }, name: "expiry", expireAfterSeconds: 0 },
    { key: { guildId: 1, at: -1 }, name: "guild_time" },
    { key: { guildId: 1, category: 1, event: 1, at: -1 }, name: "guild_event_time" },
    { key: { guildId: 1, "actor.id": 1, at: -1 }, name: "guild_actor_time" },
    { key: { guildId: 1, "target.id": 1, at: -1 }, name: "guild_target_time" },
];

let connection: mongoose.Connection | null = null;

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
