import type { AuditChange, AuditEvent } from "@typings/audit-event";
import { L } from "@utils";

/**
 * A log message in plain words: one line saying who did what to what (with mentions), and the details behind the
 * Details button (each change as "Name: before → after", or just the value for something created or deleted). No ids,
 * no raw values: channel types by name, categories and roles as mentions, durations as "30s", times as Discord times.
 */
export interface Names { channel(id: string): string | null; role(id: string): string | null }
export interface Summary { line: string; details: string[] }

const CHANNEL_TYPES: Record<number, [string, string]> = {
    0: ["Text channel", "روم كتابي"], 2: ["Voice channel", "روم صوتي"], 4: ["Category", "كاتيقوري"], 5: ["Announcement channel", "روم إعلانات"],
    10: ["Announcement thread", "ثريد إعلانات"], 11: ["Thread", "ثريد"], 12: ["Private thread", "ثريد خاص"], 13: ["Stage channel", "روم ستيج"],
    14: ["Directory", "دليل"], 15: ["Forum channel", "روم منتدى"], 16: ["Media channel", "روم وسائط"],
};
export function channelTypeName(t: unknown): string {
    const n = Number(t);
    const pair = CHANNEL_TYPES[n];
    return pair ? L(pair[0], pair[1]) : L("Channel", "روم");
}
const lowerType = (t: unknown) => (t === undefined || t === null ? L("channel", "روم") : L(channelTypeName(t).toLowerCase(), channelTypeName(t)));

/* ------------------------------------------------------------------ values */

const snake = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
/** Changes nobody needs to read. */
const SKIP = new Set(["flags", "position", "id", "available_tags", "default_reaction_emoji", "default_sort_order", "default_forum_layout", "trigger_metadata", "avatar_hash", "icon_hash", "splash_hash", "banner_hash", "permission_overwrites", "applied_tags", "invitable", "default_thread_rate_limit_per_user", "image_hash", "entity_metadata", "location", "inviter_id", "uses", "type_hint"]);
const LABELS: Record<string, [string, string]> = {
    name: ["Name", "الاسم"], topic: ["Topic", "الوصف"], type: ["Type", "النوع"], parent_id: ["Category", "الكاتيقوري"], nsfw: ["Age-restricted", "للكبار"],
    rate_limit_per_user: ["Slowmode", "الوضع البطيء"], bitrate: ["Bitrate", "جودة الصوت"], user_limit: ["User limit", "حد الأعضاء"], rtc_region: ["Region", "المنطقة"],
    video_quality_mode: ["Video quality", "جودة الفيديو"], archived: ["Archived", "مؤرشف"], locked: ["Locked", "مقفل"], auto_archive_duration: ["Auto-archive", "أرشفة تلقائية"],
    default_auto_archive_duration: ["Auto-archive", "أرشفة تلقائية"], color: ["Colour", "اللون"], hoist: ["Shown separately", "ظاهرة لحالها"], mentionable: ["Mentionable", "قابلة للمنشن"],
    icon: ["Icon", "الأيقونة"], unicode_emoji: ["Emoji", "الإيموجي"], permissions: ["Permissions", "الصلاحيات"], allow: ["Allowed", "مسموح"], deny: ["Denied", "ممنوع"],
    nick: ["Nickname", "اللقب"], communication_disabled_until: ["Timed out until", "تايم أوت لين"], mute: ["Server muted", "ميوت"], deaf: ["Server deafened", "ديفن"],
    roles: ["Roles", "الرتب"], content: ["Message", "الرسالة"], code: ["Code", "الكود"], max_uses: ["Max uses", "أقصى استخدام"], max_age: ["Expires after", "تنتهي بعد"],
    temporary: ["Temporary", "مؤقتة"], channel_id: ["Channel", "الروم"], verification_level: ["Verification level", "مستوى التحقق"],
    explicit_content_filter: ["Content filter", "فلتر المحتوى"], afk_channel_id: ["AFK channel", "روم AFK"], afk_timeout: ["AFK timeout", "مهلة AFK"],
    system_channel_id: ["System channel", "روم النظام"], rules_channel_id: ["Rules channel", "روم القوانين"], public_updates_channel_id: ["Updates channel", "روم التحديثات"],
    vanity_url_code: ["Vanity link", "الرابط المخصص"], description: ["Description", "الوصف"], banner: ["Banner", "البانر"], splash: ["Invite background", "خلفية الدعوة"],
    preferred_locale: ["Language", "اللغة"], premium_progress_bar_enabled: ["Boost bar", "شريط البوست"], mfa_level: ["2FA for moderators", "التحقق الثنائي"],
    status: ["Status", "الحالة"], entity_type: ["Where", "المكان"], scheduled_start_time: ["Starts", "يبدأ"], scheduled_end_time: ["Ends", "ينتهي"],
    privacy_level: ["Privacy", "الخصوصية"], enabled: ["Enabled", "مفعّل"], event_type: ["Runs on", "يشتغل على"], trigger_type: ["Trigger", "المحرك"],
    exempt_roles: ["Exempt roles", "رتب مستثناة"], exempt_channels: ["Exempt channels", "رومات مستثناة"], actions: ["Actions", "الإجراءات"],
    global_name: ["Display name", "الاسم الظاهر"], username: ["Username", "اسم المستخدم"], tags: ["Tags", "الوسوم"], volume: ["Volume", "الصوت"], emoji_name: ["Emoji", "الإيموجي"],
    channel: ["Channel", "الروم"], avatar: ["Server avatar", "صورة السيرفر"],
};
const label = (k: string) => { const p = LABELS[k]; return p ? L(p[0], p[1]) : k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()); };
const CHANNEL_KEYS = new Set(["parent_id", "channel_id", "afk_channel_id", "system_channel_id", "rules_channel_id", "public_updates_channel_id", "channel"]);
const SECONDS_KEYS = new Set(["rate_limit_per_user", "afk_timeout", "max_age"]);
const MINUTES_KEYS = new Set(["auto_archive_duration", "default_auto_archive_duration"]);

const duration = (s: number) => (s >= 86400 && s % 86400 === 0 ? `${s / 86400}d` : s >= 3600 && s % 3600 === 0 ? `${s / 3600}h` : s >= 60 && s % 60 === 0 ? `${s / 60}m` : `${s}s`);
const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** One value, readable. Null when there's nothing worth showing. */
function show(key: string, v: unknown): string | null {
    if (isEmpty(v)) return null;
    if (key === "type") return channelTypeName(v);
    if (CHANNEL_KEYS.has(key) && typeof v === "string") return `<#${v}>`;
    if (key === "color" && typeof v === "number") return v ? `#${v.toString(16).padStart(6, "0")}` : null;
    if (key === "bitrate" && typeof v === "number") return `${Math.round(v / 1000)} kbps`;
    if (SECONDS_KEYS.has(key) && typeof v === "number") return v ? duration(v) : L("off", "مطفأ");
    if (MINUTES_KEYS.has(key) && typeof v === "number") return duration(v * 60);
    if (key === "user_limit" && v === 0) return L("no limit", "بلا حد");
    if ((key === "communication_disabled_until" || key.endsWith("_time")) && typeof v === "string" && !Number.isNaN(Date.parse(v))) return `<t:${Math.floor(Date.parse(v) / 1000)}:f>`;
    if (typeof v === "boolean") return v ? L("on", "مفعّل") : L("off", "مطفأ");
    if (Array.isArray(v)) {
        if (v.every((x) => typeof x === "string")) return key.includes("role") ? v.map((x) => `<@&${x}>`).join(", ") : key.includes("channel") ? v.map((x) => `<#${x}>`).join(", ") : (v as string[]).join(", ");
        const named = v.map((x) => (x && typeof x === "object" && "name" in x ? String((x as { name: unknown }).name) : null)).filter(Boolean);
        return named.length ? named.join(", ") : L(`${v.length} items`, `${v.length} عناصر`);
    }
    if (typeof v === "object") return null;
    const s = String(v);
    return s.length > 300 ? `${s.slice(0, 299)}…` : s;
}

/** Default values a created thing starts with, not worth listing. */
const isDefault = (key: string, v: unknown) => key !== "type" && (v === false || v === 0 || isEmpty(v) || (key === "user_limit" && v === 0));

function detailLines(e: AuditEvent, mode: "create" | "delete" | "update"): string[] {
    const out: string[] = [];
    for (const c of e.changes as AuditChange[]) {
        const key = snake(c.key);
        if (SKIP.has(key)) continue;
        if (key === "permissions" || key === "allow" || key === "deny") {
            const words = (p: string) => p.replace(/([a-z])([A-Z])/g, "$1 $2");
            const added = ((c.after as string[] | null) ?? []).map(words);
            const removed = ((c.before as string[] | null) ?? []).map(words);
            if (added.length) out.push(`${label(key)}: + ${added.join(", ")}`);
            if (removed.length) out.push(`${label(key)}: − ${removed.join(", ")}`);
            continue;
        }
        if (key === "roles") {
            const a = (c.after as string[] | null) ?? [];
            const b = (c.before as string[] | null) ?? [];
            if (a.length) out.push(`${label(key)}: + ${a.join(", ")}`);
            if (b.length) out.push(`${label(key)}: − ${b.join(", ")}`);
            continue;
        }
        if (mode === "create") {
            if (isDefault(key, c.after)) continue;
            const v = show(key, c.after);
            if (v) out.push(`${label(key)}: ${v}`);
        } else if (mode === "delete") {
            if (isDefault(key, c.before)) continue;
            const v = show(key, c.before);
            if (v) out.push(`${label(key)}: ${v}`);
        } else {
            const b = show(key, c.before) ?? L("none", "لا شيء");
            const a = show(key, c.after) ?? L("none", "لا شيء");
            if (a !== b) out.push(`${label(key)}: ${b} → ${a}`);
        }
    }
    return out;
}

/* ------------------------------------------------------------------ the line */

const user = (id: string | null | undefined) => (id ? `<@${id}>` : L("Someone", "أحد"));
const chan = (id: string | null | undefined) => (id ? `<#${id}>` : L("a channel", "روم"));
const bold = (s: string | null | undefined) => `**${s || "?"}**`;
const onOff = (e: AuditEvent) => Boolean(e.changes[0]?.after);

export function summarize(e: AuditEvent, names: Names): Summary {
    const a = user(e.actor?.id);
    const t = e.target;
    const tUser = user(t?.id);
    const x = e.extra as Record<string, unknown>;
    const typeOf = () => x.type ?? e.changes.find((c) => c.key === "type")?.after ?? e.changes.find((c) => c.key === "type")?.before;
    const channelHere = chan(e.channelId);
    const roles = ((x.roles as { id: string; name: string }[] | undefined) ?? []).map((r) => `<@&${r.id}>`).join(", ") || L("a role", "رتبة");
    const self = e.actor?.id && e.actor.id === t?.id;
    const n = (v: unknown) => Number(v ?? 0).toLocaleString("en");
    const lines: Record<string, () => string> = {
        channel_create: () => L(`${a} created ${lowerType(typeOf())} ${chan(t?.id)}`, `${a} أنشأ ${lowerType(typeOf())} ${chan(t?.id)}`),
        channel_update: () => L(`${a} updated ${chan(t?.id)}`, `${a} عدّل ${chan(t?.id)}`),
        channel_delete: () => L(`${a} deleted ${lowerType(typeOf())} ${bold(`#${t?.name}`)}`, `${a} حذف ${lowerType(typeOf())} ${bold(`#${t?.name}`)}`),
        overwrite_create: () => L(`${a} added permissions in ${chan(t?.id)}`, `${a} أضاف صلاحيات في ${chan(t?.id)}`),
        overwrite_update: () => L(`${a} changed permissions in ${chan(t?.id)}`, `${a} عدّل الصلاحيات في ${chan(t?.id)}`),
        overwrite_delete: () => L(`${a} removed permissions in ${chan(t?.id)}`, `${a} شال صلاحيات من ${chan(t?.id)}`),
        voice_status_update: () => L(`${a} changed the status of ${chan(t?.id)}`, `${a} غيّر حالة ${chan(t?.id)}`),
        channel_pins_update: () => L(`Pinned messages changed in ${chan(t?.id)}`, `تغيّرت الرسائل المثبتة في ${chan(t?.id)}`),
        thread_create: () => L(`${a} created thread ${chan(t?.id)}`, `${a} أنشأ ثريد ${chan(t?.id)}`),
        thread_update: () => L(`${a} updated thread ${chan(t?.id)}`, `${a} عدّل ثريد ${chan(t?.id)}`),
        thread_delete: () => L(`${a} deleted thread ${bold(t?.name)}`, `${a} حذف ثريد ${bold(t?.name)}`),
        role_create: () => L(`${a} created role <@&${t?.id}>`, `${a} أنشأ رتبة <@&${t?.id}>`),
        role_update: () => L(`${a} updated role <@&${t?.id}>`, `${a} عدّل رتبة <@&${t?.id}>`),
        role_delete: () => L(`${a} deleted role ${bold(`@${t?.name}`)}`, `${a} حذف رتبة ${bold(`@${t?.name}`)}`),
        member_role_add: () => L(`${a} gave ${roles} to ${tUser}`, `${a} أعطى ${roles} لـ ${tUser}`),
        member_role_remove: () => L(`${a} removed ${roles} from ${tUser}`, `${a} سحب ${roles} من ${tUser}`),
        member_join: () => L(`${tUser} joined the server`, `${tUser} دخل السيرفر`),
        member_leave: () => L(`${tUser} left the server`, `${tUser} طلع من السيرفر`),
        member_kick: () => L(`${a} kicked ${tUser}`, `${a} طرد ${tUser}`),
        member_prune: () => L(`${a} pruned ${n(x.removed)} inactive members`, `${a} نظّف ${n(x.removed)} عضو غير نشط`),
        member_nickname: () => (self ? L(`${tUser} changed their nickname`, `${tUser} غيّر لقبه`) : L(`${a} changed the nickname of ${tUser}`, `${a} غيّر لقب ${tUser}`)),
        member_timeout: () => L(`${a} timed out ${tUser}`, `${a} أعطى تايم أوت لـ ${tUser}`),
        member_timeout_remove: () => L(`${a} removed the timeout of ${tUser}`, `${a} فك التايم أوت عن ${tUser}`),
        member_avatar: () => L(`${tUser} changed their server avatar`, `${tUser} غيّر صورته في السيرفر`),
        member_username: () => L(`${tUser} changed their name`, `${tUser} غيّر اسمه`),
        member_screening_pass: () => L(`${tUser} passed membership screening`, `${tUser} اجتاز التحقق`),
        member_boost_start: () => L(`${tUser} boosted the server`, `${tUser} عزّز السيرفر`),
        member_boost_end: () => L(`${tUser} stopped boosting`, `${tUser} وقّف التعزيز`),
        member_tag_add: () => L(`${tUser} put on the server tag`, `${tUser} حط تاق السيرفر`),
        member_tag_remove: () => L(`${tUser} took off the server tag`, `${tUser} شال تاق السيرفر`),
        member_ban: () => L(`${a} banned ${tUser}`, `${a} حظر ${tUser}`),
        member_unban: () => L(`${a} unbanned ${tUser}`, `${a} فك الحظر عن ${tUser}`),
        bot_add: () => L(`${a} added the bot ${tUser}`, `${a} أضاف البوت ${tUser}`),
        command_permission_update: () => L(`${a} changed command permissions`, `${a} عدّل صلاحيات الأوامر`),
        message_delete: () => {
            const by = user(x.authorId as string | undefined);
            return e.actor && e.actor.id !== x.authorId
                ? L(`${a} deleted a message by ${by} in ${channelHere}`, `${a} حذف رسالة ${by} في ${channelHere}`)
                : L(`A message by ${by} was deleted in ${channelHere}`, `انحذفت رسالة ${by} في ${channelHere}`);
        },
        message_bulk_delete: () => L(`${e.actor ? a : L("Someone", "أحد")} deleted ${n(x.count)} messages in ${channelHere}`, `${e.actor ? a : "أحد"} حذف ${n(x.count)} رسالة في ${channelHere}`),
        message_update: () => L(`${user(x.authorId as string | undefined)} edited a message in ${channelHere}`, `${user(x.authorId as string | undefined)} عدّل رسالة في ${channelHere}`),
        message_pin: () => L(`${a} pinned a message in ${channelHere}`, `${a} ثبّت رسالة في ${channelHere}`),
        message_unpin: () => L(`${a} unpinned a message in ${channelHere}`, `${a} شال تثبيت رسالة في ${channelHere}`),
        poll_end: () => L(`A poll ended in ${channelHere}`, `انتهى تصويت في ${channelHere}`),
        voice_join: () => L(`${tUser} joined ${channelHere}`, `${tUser} دخل ${channelHere}`),
        voice_leave: () => L(`${tUser} left ${channelHere}`, `${tUser} طلع من ${channelHere}`),
        voice_move: () => { const c = e.changes.find((y) => y.key === "channel"); return L(`${tUser} moved from ${chan(c?.before as string)} to ${chan(c?.after as string)}`, `${tUser} انتقل من ${chan(c?.before as string)} إلى ${chan(c?.after as string)}`); },
        voice_move_by: () => L(`${a} moved ${n(x.count)} member(s) to ${channelHere}`, `${a} سحب ${n(x.count)} عضو إلى ${channelHere}`),
        voice_disconnect_by: () => L(`${a} disconnected ${n(x.count)} member(s) from voice`, `${a} فصل ${n(x.count)} عضو من الصوت`),
        voice_server_mute: () => (onOff(e) ? L(`${a} server-muted ${tUser}`, `${a} أعطى ميوت لـ ${tUser}`) : L(`${a} unmuted ${tUser}`, `${a} فك الميوت عن ${tUser}`)),
        voice_server_deafen: () => (onOff(e) ? L(`${a} server-deafened ${tUser}`, `${a} أعطى ديفن لـ ${tUser}`) : L(`${a} undeafened ${tUser}`, `${a} فك الديفن عن ${tUser}`)),
        voice_self_mute: () => (onOff(e) ? L(`${tUser} muted themself`, `${tUser} سوّى ميوت لنفسه`) : L(`${tUser} unmuted themself`, `${tUser} فك الميوت عن نفسه`)),
        voice_self_deafen: () => (onOff(e) ? L(`${tUser} deafened themself`, `${tUser} سوّى ديفن لنفسه`) : L(`${tUser} undeafened themself`, `${tUser} فك الديفن عن نفسه`)),
        voice_stream: () => (onOff(e) ? L(`${tUser} started sharing their screen in ${channelHere}`, `${tUser} بدأ مشاركة الشاشة في ${channelHere}`) : L(`${tUser} stopped sharing their screen`, `${tUser} وقّف مشاركة الشاشة`)),
        voice_camera: () => (onOff(e) ? L(`${tUser} turned on their camera in ${channelHere}`, `${tUser} شغّل الكاميرا في ${channelHere}`) : L(`${tUser} turned off their camera`, `${tUser} طفّى الكاميرا`)),
        stage_create: () => L(`${a} started a stage in ${channelHere}: ${bold(t?.name)}`, `${a} بدأ ستيج في ${channelHere}: ${bold(t?.name)}`),
        stage_update: () => L(`${a} updated the stage in ${channelHere}`, `${a} عدّل الستيج في ${channelHere}`),
        stage_delete: () => L(`${a} ended the stage in ${channelHere}`, `${a} أنهى الستيج في ${channelHere}`),
        invite_create: () => L(`${a} created invite ${bold(t?.name)}${e.channelId ? ` for ${channelHere}` : ""}`, `${a} أنشأ دعوة ${bold(t?.name)}${e.channelId ? ` لـ ${channelHere}` : ""}`),
        invite_delete: () => L(`${a} deleted invite ${bold(t?.name)}`, `${a} حذف دعوة ${bold(t?.name)}`),
        invite_used: () => (x.code
            ? L(`${tUser} joined with invite ${bold(String(x.code))}${x.inviterId ? ` from ${user(String(x.inviterId))}` : ""}`, `${tUser} دخل بدعوة ${bold(String(x.code))}${x.inviterId ? ` من ${user(String(x.inviterId))}` : ""}`)
            : L(`${tUser} joined (invite unknown)`, `${tUser} دخل (الدعوة غير معروفة)`)),
        guild_update: () => L(`${a} changed the server settings`, `${a} عدّل إعدادات السيرفر`),
        onboarding_update: () => L(`${a} changed the onboarding`, `${a} عدّل الأونبوردنق`),
        onboarding_prompt_create: () => L(`${a} added an onboarding question`, `${a} أضاف سؤال أونبوردنق`),
        onboarding_prompt_update: () => L(`${a} changed an onboarding question`, `${a} عدّل سؤال أونبوردنق`),
        onboarding_prompt_delete: () => L(`${a} removed an onboarding question`, `${a} حذف سؤال أونبوردنق`),
        home_settings_update: () => L(`${a} changed the server guide`, `${a} عدّل دليل السيرفر`),
        integration_create: () => L(`${a} added the integration ${bold(t?.name)}`, `${a} أضاف التكامل ${bold(t?.name)}`),
        integration_update: () => L(`${a} changed the integration ${bold(t?.name)}`, `${a} عدّل التكامل ${bold(t?.name)}`),
        integration_delete: () => L(`${a} removed the integration ${bold(t?.name)}`, `${a} حذف التكامل ${bold(t?.name)}`),
        webhook_create: () => L(`${a} created the webhook ${bold(t?.name)}`, `${a} أنشأ الويبهوك ${bold(t?.name)}`),
        webhook_update: () => L(`${a} changed the webhook ${bold(t?.name)}`, `${a} عدّل الويبهوك ${bold(t?.name)}`),
        webhook_delete: () => L(`${a} deleted the webhook ${bold(t?.name)}`, `${a} حذف الويبهوك ${bold(t?.name)}`),
        emoji_create: () => L(`${a} added the emoji ${bold(t?.name)}`, `${a} أضاف الإيموجي ${bold(t?.name)}`),
        emoji_update: () => L(`${a} changed the emoji ${bold(t?.name)}`, `${a} عدّل الإيموجي ${bold(t?.name)}`),
        emoji_delete: () => L(`${a} deleted the emoji ${bold(t?.name)}`, `${a} حذف الإيموجي ${bold(t?.name)}`),
        sticker_create: () => L(`${a} added the sticker ${bold(t?.name)}`, `${a} أضاف الستيكر ${bold(t?.name)}`),
        sticker_update: () => L(`${a} changed the sticker ${bold(t?.name)}`, `${a} عدّل الستيكر ${bold(t?.name)}`),
        sticker_delete: () => L(`${a} deleted the sticker ${bold(t?.name)}`, `${a} حذف الستيكر ${bold(t?.name)}`),
        sound_create: () => L(`${a} added the sound ${bold(t?.name)}`, `${a} أضاف الصوت ${bold(t?.name)}`),
        sound_update: () => L(`${a} changed the sound ${bold(t?.name)}`, `${a} عدّل الصوت ${bold(t?.name)}`),
        sound_delete: () => L(`${a} deleted the sound ${bold(t?.name)}`, `${a} حذف الصوت ${bold(t?.name)}`),
        scheduled_event_create: () => L(`${a} created the event ${bold(t?.name)}`, `${a} أنشأ الفعالية ${bold(t?.name)}`),
        scheduled_event_update: () => L(`${a} changed the event ${bold(t?.name)}`, `${a} عدّل الفعالية ${bold(t?.name)}`),
        scheduled_event_delete: () => L(`${a} deleted the event ${bold(t?.name)}`, `${a} حذف الفعالية ${bold(t?.name)}`),
        scheduled_event_user_add: () => L(`${a} is interested in ${bold(t?.name)}`, `${a} مهتم بـ ${bold(t?.name)}`),
        scheduled_event_user_remove: () => L(`${a} is no longer interested in ${bold(t?.name)}`, `${a} ما عاد مهتم بـ ${bold(t?.name)}`),
        automod_rule_create: () => L(`${a} created the AutoMod rule ${bold(t?.name)}`, `${a} أنشأ قاعدة الأوتومود ${bold(t?.name)}`),
        automod_rule_update: () => L(`${a} changed the AutoMod rule ${bold(t?.name)}`, `${a} عدّل قاعدة الأوتومود ${bold(t?.name)}`),
        automod_rule_delete: () => L(`${a} deleted the AutoMod rule ${bold(t?.name)}`, `${a} حذف قاعدة الأوتومود ${bold(t?.name)}`),
        automod_block: () => L(`AutoMod blocked a message by ${tUser}${e.channelId ? ` in ${channelHere}` : ""}`, `الأوتومود منع رسالة ${tUser}${e.channelId ? ` في ${channelHere}` : ""}`),
        automod_flag: () => L(`AutoMod flagged a message by ${tUser}`, `الأوتومود نبّه على رسالة ${tUser}`),
        automod_timeout: () => L(`AutoMod timed out ${tUser}`, `الأوتومود أعطى تايم أوت لـ ${tUser}`),
        automod_quarantine: () => L(`AutoMod quarantined ${tUser}`, `الأوتومود عزل ${tUser}`),
        // Temp voice (features/tempvoice/functions/log.ts): the room is the target, the person in extra.member / extra.to.
        tempvoice_open: () => L(`${a} opened ${chan(e.channelId)}${x.hub ? ` (${x.hub})` : ""}`, `${a} فتح ${chan(e.channelId)}${x.hub ? ` (${x.hub})` : ""}`),
        tempvoice_close: () => L(`${bold(t?.name)} was closed${x.why === "owner" ? ` by ${a}` : x.why === "empty" ? " (empty)" : ""}`, `انقفلت ${bold(t?.name)}${x.why === "owner" ? ` بواسطة ${a}` : x.why === "empty" ? " (فاضية)" : ""}`),
        tempvoice_rename: () => L(`${a} renamed ${chan(e.channelId)} to ${bold(String(x.name ?? ""))}`, `${a} غيّر اسم ${chan(e.channelId)} إلى ${bold(String(x.name ?? ""))}`),
        tempvoice_privacy: () => {
            const what: Record<string, [string, string]> = { locked: ["locked", "قفل"], unlocked: ["unlocked", "فتح"], hidden: ["hid", "أخفى"], shown: ["showed", "أظهر"], chatLocked: ["locked the chat of", "قفل شات"], chatUnlocked: ["opened the chat of", "فتح شات"] };
            const [en, ar] = what[String(x.change)] ?? ["changed", "عدّل"];
            return L(`${a} ${en} ${chan(e.channelId)}`, `${a} ${ar} ${chan(e.channelId)}`);
        },
        tempvoice_claim: () => L(`${a} claimed ${chan(e.channelId)}`, `${a} أخذ ${chan(e.channelId)}`),
        tempvoice_transfer: () => L(`${a} gave ${chan(e.channelId)} to ${user(x.to as string)}`, `${a} نقل ${chan(e.channelId)} إلى ${user(x.to as string)}`),
        tempvoice_block: () => (x.blocked === false
            ? L(`${a} unblocked ${user(x.member as string)} from ${chan(e.channelId)}`, `${a} فك حظر ${user(x.member as string)} من ${chan(e.channelId)}`)
            : L(`${a} blocked ${user(x.member as string)} from ${chan(e.channelId)}`, `${a} حظر ${user(x.member as string)} من ${chan(e.channelId)}`)),
        tempvoice_kick: () => L(`${a} kicked ${user(x.member as string)} from ${chan(e.channelId)}`, `${a} طرد ${user(x.member as string)} من ${chan(e.channelId)}`),
    };
    const line = (lines[e.event] ?? (() => `${a} — ${e.event} — ${t?.name ?? ""}`))();

    const mode = /_(create|add|start)$/.test(e.event) ? "create" : /_(delete|remove|end)$/.test(e.event) ? "delete" : "update";
    const details = detailLines(e, mode);
    // What only the event's own data knows.
    if (e.event === "member_join" && typeof x.accountAgeDays === "number") details.push(L(`Account age: ${n(x.accountAgeDays)} days`, `عمر الحساب: ${n(x.accountAgeDays)} يوم`));
    if (e.event === "member_timeout" && typeof x.until === "number") details.push(L(`Until: <t:${Math.floor(x.until / 1000)}:f>`, `لين: <t:${Math.floor(x.until / 1000)}:f>`));
    if (e.event === "message_delete" || e.event === "message_update") {
        const content = e.event === "message_update" ? null : x.content;
        if (typeof content === "string" && content.trim()) details.push(`${L("Message", "الرسالة")}:\n>>> ${content.slice(0, 1500)}`);
        else if (e.event === "message_delete" && content === null) details.push(L("Message text not available", "نص الرسالة غير متوفر"));
        const files = (x.attachments as string[] | undefined) ?? [];
        if (files.length) details.push(`${L("Attachments", "المرفقات")}: ${files.length}`);
    }
    // A bulk delete: whose messages went (no text in Discord: the page link shows them, admins only).
    if (e.event === "message_bulk_delete") {
        const authors = Array.isArray(x.authors) ? (x.authors as { id: string; count: number }[]) : [];
        for (const w of authors.slice(0, 25)) details.push(`${user(w.id)} — ${n(w.count)} ${L(w.count === 1 ? "message" : "messages", "رسالة")}`);
        if (authors.length > 25) details.push(L(`+${n(authors.length - 25)} more`, `+${n(authors.length - 25)} غيرهم`));
        if (typeof x.missing === "number" && x.missing > 0) details.push(L(`Not saved: ${n(x.missing)}`, `غير محفوظة: ${n(x.missing)}`));
    }
    if ((e.event === "member_leave") && Array.isArray(x.roles) && x.roles.length) details.push(`${L("Roles", "الرتب")}: ${(x.roles as string[]).slice(0, 15).join(", ")}`);
    if (e.event.startsWith("overwrite_") && typeof x.overwriteId === "string") {
        const who = x.overwriteType === 1 || x.overwriteType === "1" || x.overwriteType === "member" ? `<@${x.overwriteId}>` : `<@&${x.overwriteId}>`;
        details.unshift(`${L("For", "لـ")}: ${who}`);
    }
    if (e.event.startsWith("automod_") && typeof x.rule === "string") details.push(`${L("Rule", "القاعدة")}: ${x.rule}`);
    if (typeof x.matchedKeyword === "string") details.push(`${L("Matched", "الكلمة")}: ${x.matchedKeyword}`);
    void names;
    return { line, details };
}
