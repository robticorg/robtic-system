import { Schema, model, type Document } from "mongoose";

/** A message design from the dashboard's builder (Embed or Components) — see apps/bot/src/utils/announce-design.ts. */
export interface AuditDesignDoc { format: "embed" | "components"; blocks?: unknown[]; embed?: Record<string, unknown> }

/** The Details button under this category's messages (label, emoji, colour), or hidden. */
export interface AuditButtonDoc { show: boolean; label: string; emoji: string; style: "primary" | "secondary" | "success" | "danger" }
/** `ignoreIds`: channels and categories whose events this category never posts (a thread follows its channel). */
export interface AuditCategorySettingsDoc { channelId: string | null; design: AuditDesignDoc | null; button?: AuditButtonDoc; ignoreIds?: string[] }
export interface AuditEventSettingsDoc { enabled: boolean; channelId: string | null; design: AuditDesignDoc | null }

/**
 * Where a server's audit log is posted and how it looks (dashboard → Logs). Written by robtic-discord
 * (libs/server/src/real/system.ts, collection `auditlogsettings`); `broken` is written only by the bot, when a log
 * channel is gone or the bot can't post there, and shown as a warning on the dashboard.
 *
 * A missing category or event means its defaults: on, the category's channel, the built-in design. Saving to the
 * audit database never depends on any of this.
 */
export interface AuditLogSettingsDoc {
    guildId: string;
    categories: Partial<Record<string, AuditCategorySettingsDoc>>;
    events: Partial<Record<string, AuditEventSettingsDoc>>;
    broken: Partial<Record<string, string>>;
}

export interface IAuditLogSettings extends AuditLogSettingsDoc, Omit<Document, "_id"> {
    createdAt: Date;
    updatedAt: Date;
}

const auditLogSettingsSchema = new Schema<IAuditLogSettings>(
    {
        guildId: { type: String, required: true, unique: true, index: true },
        categories: { type: Schema.Types.Mixed, default: {} },
        events: { type: Schema.Types.Mixed, default: {} },
        broken: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true, collection: "auditlogsettings", minimize: false },
);

export const AuditLogSettings = model<IAuditLogSettings>("AuditLogSettings", auditLogSettingsSchema);
