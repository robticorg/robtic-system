import type { AuditLogSettingsDoc } from "@database/models/AuditLogSettings";

/** The old `/security channel-set` keys and the audit events they become. */
const OLD_TO_EVENT: Record<string, string> = {
    member_join: "member_join",
    member_leave: "member_leave",
    member_kick: "member_kick",
    member_ban: "member_ban",
    message_delete: "message_delete",
    channel_create: "channel_create",
    channel_delete: "channel_delete",
    role_update: "role_update",
};

/** The old catch-all channel becomes the default of the categories the old logs covered — no others, so nothing new floods it. */
const GENERIC_CATEGORIES = ["channels", "roles", "members", "moderation", "messages"];

/** A server's old audit channels (moderation security config) as the new settings. Empty values are skipped. */
export function migrateAuditChannels(old: Record<string, string> | null | undefined): Pick<AuditLogSettingsDoc, "categories" | "events"> {
    const events: AuditLogSettingsDoc["events"] = {};
    const categories: AuditLogSettingsDoc["categories"] = {};
    if (!old) return { events, categories };
    for (const [oldKey, event] of Object.entries(OLD_TO_EVENT)) {
        const channelId = old[oldKey]?.trim();
        if (channelId) events[event] = { enabled: true, channelId, design: null };
    }
    const generic = old.generic?.trim();
    if (generic) for (const c of GENERIC_CATEGORIES) categories[c] = { channelId: generic, design: null };
    return { events, categories };
}
