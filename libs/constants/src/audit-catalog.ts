import type { AuditCategory, AuditTarget } from "@typings/audit-event";

/**
 * Every server event the audit log records, by category. The dashboard (robtic-discord `libs/shared/src/audit-log.ts`)
 * keeps the same keys in the same order — change both together.
 *
 * `source`: "A" = only Discord's audit log has it (who did it is known), "G" = only the gateway (the member themself, or
 * unknown), "AG" = both, merged by the correlator.
 */
export const AUDIT_CATEGORIES = [
    "channels", "threads", "roles", "members", "moderation", "messages", "voice",
    "invites", "server", "expressions", "events", "automod", "tempvoice", "other", "robtic",
] as const satisfies readonly AuditCategory[];

export type AuditSource = "A" | "G" | "AG";
export interface AuditEventDef { key: string; category: AuditCategory; source: AuditSource; name: string; nameAr: string }

type Row = [key: string, source: AuditSource, name: string, nameAr: string];

const ROWS: Record<Exclude<AuditCategory, "robtic">, Row[]> = {
    channels: [
        ["channel_create", "AG", "Channel created", "إنشاء روم"],
        ["channel_update", "AG", "Channel updated", "تعديل روم"],
        ["channel_delete", "AG", "Channel deleted", "حذف روم"],
        ["overwrite_create", "A", "Permission added", "إضافة صلاحية"],
        ["overwrite_update", "A", "Permission changed", "تعديل صلاحية"],
        ["overwrite_delete", "A", "Permission removed", "حذف صلاحية"],
        ["voice_status_update", "A", "Voice channel status", "حالة الروم الصوتي"],
        ["channel_pins_update", "G", "Pins changed", "تغيير التثبيتات"],
    ],
    threads: [
        ["thread_create", "AG", "Thread created", "إنشاء ثريد"],
        ["thread_update", "AG", "Thread updated", "تعديل ثريد"],
        ["thread_delete", "AG", "Thread deleted", "حذف ثريد"],
    ],
    roles: [
        ["role_create", "AG", "Role created", "إنشاء رتبة"],
        ["role_update", "AG", "Role updated", "تعديل رتبة"],
        ["role_delete", "AG", "Role deleted", "حذف رتبة"],
        ["member_role_add", "AG", "Role given", "إعطاء رتبة"],
        ["member_role_remove", "AG", "Role removed", "سحب رتبة"],
    ],
    members: [
        ["member_join", "G", "Member joined", "دخول عضو"],
        ["member_leave", "G", "Member left", "خروج عضو"],
        ["member_kick", "A", "Member kicked", "طرد عضو"],
        ["member_prune", "A", "Members pruned", "تنظيف الأعضاء"],
        ["member_nickname", "AG", "Nickname changed", "تغيير اللقب"],
        ["member_timeout", "AG", "Timed out", "تايم أوت"],
        ["member_timeout_remove", "AG", "Timeout removed", "فك التايم أوت"],
        ["member_avatar", "G", "Server avatar changed", "تغيير صورة السيرفر"],
        ["member_username", "G", "Username changed", "تغيير اسم المستخدم"],
    ],
    moderation: [
        ["member_ban", "AG", "Member banned", "حظر عضو"],
        ["member_unban", "AG", "Member unbanned", "فك حظر عضو"],
        ["bot_add", "A", "Bot added", "إضافة بوت"],
        ["command_permission_update", "A", "Command permissions changed", "تعديل صلاحيات الأوامر"],
    ],
    messages: [
        ["message_delete", "AG", "Message deleted", "حذف رسالة"],
        ["message_bulk_delete", "AG", "Messages bulk deleted", "حذف رسائل جماعي"],
        ["message_update", "G", "Message edited", "تعديل رسالة"],
        ["message_pin", "A", "Message pinned", "تثبيت رسالة"],
        ["message_unpin", "A", "Message unpinned", "إلغاء تثبيت رسالة"],
        ["poll_end", "G", "Poll ended", "انتهاء تصويت"],
    ],
    voice: [
        ["voice_join", "G", "Joined voice", "دخول الصوت"],
        ["voice_leave", "G", "Left voice", "خروج من الصوت"],
        ["voice_move", "G", "Switched voice channel", "تنقل بين الرومات"],
        ["voice_move_by", "A", "Moved by someone", "سحب لروم آخر"],
        ["voice_disconnect_by", "A", "Disconnected by someone", "فصل من الصوت"],
        ["voice_server_mute", "AG", "Server muted", "ميوت من السيرفر"],
        ["voice_server_deafen", "AG", "Server deafened", "ديفن من السيرفر"],
        ["voice_self_mute", "G", "Muted themself", "ميوت ذاتي"],
        ["voice_self_deafen", "G", "Deafened themself", "ديفن ذاتي"],
        ["voice_stream", "G", "Screen share", "مشاركة الشاشة"],
        ["voice_camera", "G", "Camera", "الكاميرا"],
        ["stage_create", "AG", "Stage started", "بدء ستيج"],
        ["stage_update", "AG", "Stage updated", "تعديل ستيج"],
        ["stage_delete", "AG", "Stage ended", "انتهاء ستيج"],
    ],
    invites: [
        ["invite_create", "AG", "Invite created", "إنشاء دعوة"],
        ["invite_delete", "AG", "Invite deleted", "حذف دعوة"],
        ["invite_used", "G", "Joined with invite", "دخول بدعوة"],
    ],
    server: [
        ["guild_update", "AG", "Server settings changed", "تعديل إعدادات السيرفر"],
        ["onboarding_update", "A", "Onboarding changed", "تعديل الأونبوردنق"],
        ["onboarding_prompt_create", "A", "Onboarding question added", "إضافة سؤال أونبوردنق"],
        ["onboarding_prompt_update", "A", "Onboarding question changed", "تعديل سؤال أونبوردنق"],
        ["onboarding_prompt_delete", "A", "Onboarding question removed", "حذف سؤال أونبوردنق"],
        ["home_settings_update", "A", "Server guide changed", "تعديل دليل السيرفر"],
        ["integration_create", "A", "Integration added", "إضافة تكامل"],
        ["integration_update", "A", "Integration changed", "تعديل تكامل"],
        ["integration_delete", "A", "Integration removed", "حذف تكامل"],
        ["webhook_create", "A", "Webhook created", "إنشاء ويبهوك"],
        ["webhook_update", "A", "Webhook changed", "تعديل ويبهوك"],
        ["webhook_delete", "A", "Webhook deleted", "حذف ويبهوك"],
    ],
    expressions: [
        ["emoji_create", "AG", "Emoji added", "إضافة إيموجي"],
        ["emoji_update", "AG", "Emoji changed", "تعديل إيموجي"],
        ["emoji_delete", "AG", "Emoji deleted", "حذف إيموجي"],
        ["sticker_create", "AG", "Sticker added", "إضافة ستيكر"],
        ["sticker_update", "AG", "Sticker changed", "تعديل ستيكر"],
        ["sticker_delete", "AG", "Sticker deleted", "حذف ستيكر"],
        ["sound_create", "AG", "Sound added", "إضافة صوت"],
        ["sound_update", "AG", "Sound changed", "تعديل صوت"],
        ["sound_delete", "AG", "Sound deleted", "حذف صوت"],
    ],
    events: [
        ["scheduled_event_create", "AG", "Event created", "إنشاء فعالية"],
        ["scheduled_event_update", "AG", "Event changed", "تعديل فعالية"],
        ["scheduled_event_delete", "AG", "Event deleted", "حذف فعالية"],
        ["scheduled_event_user_add", "G", "Interested in event", "مهتم بالفعالية"],
        ["scheduled_event_user_remove", "G", "No longer interested", "إلغاء الاهتمام"],
    ],
    automod: [
        ["automod_rule_create", "AG", "AutoMod rule created", "إنشاء قاعدة أوتومود"],
        ["automod_rule_update", "AG", "AutoMod rule changed", "تعديل قاعدة أوتومود"],
        ["automod_rule_delete", "AG", "AutoMod rule deleted", "حذف قاعدة أوتومود"],
        ["automod_block", "AG", "Message blocked", "حظر رسالة"],
        ["automod_flag", "A", "Message flagged", "تنبيه على رسالة"],
        ["automod_timeout", "A", "Timed out by AutoMod", "تايم أوت من الأوتومود"],
        ["automod_quarantine", "A", "Quarantined by AutoMod", "عزل من الأوتومود"],
    ],
    // Robtic Voice's temp rooms (the bot's own events: features/tempvoice/functions/log.ts).
    tempvoice: [
        ["tempvoice_open", "G", "Room opened", "فتح غرفة"],
        ["tempvoice_close", "G", "Room closed", "إغلاق غرفة"],
        ["tempvoice_rename", "G", "Room renamed", "تغيير اسم غرفة"],
        ["tempvoice_privacy", "G", "Room locked or hidden", "قفل أو إخفاء غرفة"],
        ["tempvoice_claim", "G", "Room claimed", "أخذ غرفة"],
        ["tempvoice_transfer", "G", "Room given away", "نقل ملكية غرفة"],
        ["tempvoice_block", "G", "Blocked from a room", "حظر من غرفة"],
        ["tempvoice_kick", "G", "Kicked from a room", "طرد من غرفة"],
    ],
    other: [
        ["member_screening_pass", "G", "Passed screening", "اجتياز التحقق"],
        ["member_boost_start", "G", "Boost started", "بدء البوست"],
        ["member_boost_end", "G", "Boost ended", "انتهاء البوست"],
        ["member_tag_add", "G", "Server tag added", "إضافة تاق السيرفر"],
        ["member_tag_remove", "G", "Server tag removed", "إزالة تاق السيرفر"],
    ],
};

export const AUDIT_EVENTS: readonly AuditEventDef[] = (Object.entries(ROWS) as [AuditCategory, Row[]][]).flatMap(([category, rows]) =>
    rows.map(([key, source, name, nameAr]) => ({ key, category, source, name, nameAr })),
);

const BY_KEY = new Map(AUDIT_EVENTS.map((e) => [e.key, e]));

/** The catalogue entry for an event key, or undefined. */
export function auditEventDef(key: string): AuditEventDef | undefined {
    return BY_KEY.get(key);
}

const DAY_MS = 86_400_000;
/** How long saved events are kept: messages 90 days, everything else 30. */
export const AUDIT_RETENTION_DAYS = { default: 30, messages: 90 } as const;

export function auditExpiry(category: AuditCategory, at: Date): Date {
    const days = category === "messages" ? AUDIT_RETENTION_DAYS.messages : AUDIT_RETENTION_DAYS.default;
    return new Date(at.getTime() + days * DAY_MS);
}

/** `<guildId>:<auditEntryId>:<event>` when Discord gave one (one entry can be several events: a role swap), else `<guildId>:<event>:<targetId|->:<ms>`. */
export function auditEventId(e: { guildId: string; event: string; auditEntryId: string | null; target: AuditTarget | null; at: Date }): string {
    if (e.auditEntryId) return `${e.guildId}:${e.auditEntryId}:${e.event}`;
    return `${e.guildId}:${e.event}:${e.target?.id ?? "-"}:${e.at.getTime()}`;
}

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** Shrinks a value: long strings cut, long arrays shortened. */
function shrink(v: unknown, maxString: number, maxItems: number): unknown {
    if (typeof v === "string") return v.length > maxString ? `${v.slice(0, maxString)}…` : v;
    if (Array.isArray(v)) return v.slice(0, maxItems).map((x) => shrink(x, maxString, maxItems));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shrink(x, maxString, maxItems)]));
    return v;
}

/** Keeps event-specific data under `maxBytes` serialized: first cuts strings and arrays, then drops the largest keys. */
export function capExtra(extra: Record<string, unknown>, maxBytes = 8192): Record<string, unknown> {
    if (bytes(extra) <= maxBytes) return extra;
    for (const [maxString, maxItems] of [[4000, 100], [2000, 50], [1000, 25], [400, 10], [150, 5]] as const) {
        const out = shrink(extra, maxString, maxItems) as Record<string, unknown>;
        if (bytes(out) <= maxBytes) return out;
    }
    const out = shrink(extra, 150, 5) as Record<string, unknown>;
    const keys = Object.keys(out).sort((a, b) => bytes(out[b]) - bytes(out[a]));
    for (const k of keys) {
        if (bytes(out) <= maxBytes) break;
        delete out[k];
    }
    return out;
}
