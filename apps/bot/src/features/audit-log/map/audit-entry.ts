import { AuditLogEvent } from "discord.js";
import type { AuditChange } from "@typings/audit-event";
import type { AuditPart } from "../correlator";
import { permissionChange } from "../diff";
import { actorOf, part, target, type UserLike } from "./common";

/** Discord audit-log action → our event key and the kind of thing it targets. 24 and 25 are split by what changed. */
export const AUDIT_ACTIONS: Record<number, { key: string; type: string }> = {
    [AuditLogEvent.GuildUpdate]: { key: "guild_update", type: "guild" },
    [AuditLogEvent.ChannelCreate]: { key: "channel_create", type: "channel" },
    [AuditLogEvent.ChannelUpdate]: { key: "channel_update", type: "channel" },
    [AuditLogEvent.ChannelDelete]: { key: "channel_delete", type: "channel" },
    [AuditLogEvent.ChannelOverwriteCreate]: { key: "overwrite_create", type: "channel" },
    [AuditLogEvent.ChannelOverwriteUpdate]: { key: "overwrite_update", type: "channel" },
    [AuditLogEvent.ChannelOverwriteDelete]: { key: "overwrite_delete", type: "channel" },
    [AuditLogEvent.MemberKick]: { key: "member_kick", type: "member" },
    [AuditLogEvent.MemberPrune]: { key: "member_prune", type: "guild" },
    [AuditLogEvent.MemberBanAdd]: { key: "member_ban", type: "member" },
    [AuditLogEvent.MemberBanRemove]: { key: "member_unban", type: "member" },
    [AuditLogEvent.MemberUpdate]: { key: "member_update", type: "member" },
    [AuditLogEvent.MemberRoleUpdate]: { key: "member_role_update", type: "member" },
    [AuditLogEvent.MemberMove]: { key: "voice_move_by", type: "channel" },
    [AuditLogEvent.MemberDisconnect]: { key: "voice_disconnect_by", type: "guild" },
    [AuditLogEvent.BotAdd]: { key: "bot_add", type: "member" },
    [AuditLogEvent.RoleCreate]: { key: "role_create", type: "role" },
    [AuditLogEvent.RoleUpdate]: { key: "role_update", type: "role" },
    [AuditLogEvent.RoleDelete]: { key: "role_delete", type: "role" },
    [AuditLogEvent.InviteCreate]: { key: "invite_create", type: "invite" },
    [AuditLogEvent.InviteDelete]: { key: "invite_delete", type: "invite" },
    [AuditLogEvent.WebhookCreate]: { key: "webhook_create", type: "webhook" },
    [AuditLogEvent.WebhookUpdate]: { key: "webhook_update", type: "webhook" },
    [AuditLogEvent.WebhookDelete]: { key: "webhook_delete", type: "webhook" },
    [AuditLogEvent.EmojiCreate]: { key: "emoji_create", type: "emoji" },
    [AuditLogEvent.EmojiUpdate]: { key: "emoji_update", type: "emoji" },
    [AuditLogEvent.EmojiDelete]: { key: "emoji_delete", type: "emoji" },
    [AuditLogEvent.MessageDelete]: { key: "message_delete", type: "member" },
    [AuditLogEvent.MessageBulkDelete]: { key: "message_bulk_delete", type: "channel" },
    [AuditLogEvent.MessagePin]: { key: "message_pin", type: "member" },
    [AuditLogEvent.MessageUnpin]: { key: "message_unpin", type: "member" },
    [AuditLogEvent.IntegrationCreate]: { key: "integration_create", type: "integration" },
    [AuditLogEvent.IntegrationUpdate]: { key: "integration_update", type: "integration" },
    [AuditLogEvent.IntegrationDelete]: { key: "integration_delete", type: "integration" },
    [AuditLogEvent.StageInstanceCreate]: { key: "stage_create", type: "stage" },
    [AuditLogEvent.StageInstanceUpdate]: { key: "stage_update", type: "stage" },
    [AuditLogEvent.StageInstanceDelete]: { key: "stage_delete", type: "stage" },
    [AuditLogEvent.StickerCreate]: { key: "sticker_create", type: "sticker" },
    [AuditLogEvent.StickerUpdate]: { key: "sticker_update", type: "sticker" },
    [AuditLogEvent.StickerDelete]: { key: "sticker_delete", type: "sticker" },
    [AuditLogEvent.GuildScheduledEventCreate]: { key: "scheduled_event_create", type: "event" },
    [AuditLogEvent.GuildScheduledEventUpdate]: { key: "scheduled_event_update", type: "event" },
    [AuditLogEvent.GuildScheduledEventDelete]: { key: "scheduled_event_delete", type: "event" },
    [AuditLogEvent.ThreadCreate]: { key: "thread_create", type: "thread" },
    [AuditLogEvent.ThreadUpdate]: { key: "thread_update", type: "thread" },
    [AuditLogEvent.ThreadDelete]: { key: "thread_delete", type: "thread" },
    [AuditLogEvent.ApplicationCommandPermissionUpdate]: { key: "command_permission_update", type: "command" },
    [AuditLogEvent.SoundboardSoundCreate]: { key: "sound_create", type: "sound" },
    [AuditLogEvent.SoundboardSoundUpdate]: { key: "sound_update", type: "sound" },
    [AuditLogEvent.SoundboardSoundDelete]: { key: "sound_delete", type: "sound" },
    [AuditLogEvent.AutoModerationRuleCreate]: { key: "automod_rule_create", type: "automod_rule" },
    [AuditLogEvent.AutoModerationRuleUpdate]: { key: "automod_rule_update", type: "automod_rule" },
    [AuditLogEvent.AutoModerationRuleDelete]: { key: "automod_rule_delete", type: "automod_rule" },
    [AuditLogEvent.AutoModerationBlockMessage]: { key: "automod_block", type: "member" },
    [AuditLogEvent.AutoModerationFlagToChannel]: { key: "automod_flag", type: "member" },
    [AuditLogEvent.AutoModerationUserCommunicationDisabled]: { key: "automod_timeout", type: "member" },
    [AuditLogEvent.AutoModerationQuarantineUser]: { key: "automod_quarantine", type: "member" },
    [AuditLogEvent.OnboardingPromptCreate]: { key: "onboarding_prompt_create", type: "onboarding" },
    [AuditLogEvent.OnboardingPromptUpdate]: { key: "onboarding_prompt_update", type: "onboarding" },
    [AuditLogEvent.OnboardingPromptDelete]: { key: "onboarding_prompt_delete", type: "onboarding" },
    [AuditLogEvent.OnboardingCreate]: { key: "onboarding_update", type: "onboarding" },
    [AuditLogEvent.OnboardingUpdate]: { key: "onboarding_update", type: "onboarding" },
    [AuditLogEvent.HomeSettingsCreate]: { key: "home_settings_update", type: "guild" },
    [AuditLogEvent.HomeSettingsUpdate]: { key: "home_settings_update", type: "guild" },
    [AuditLogEvent.VoiceChannelStatusCreate]: { key: "voice_status_update", type: "channel" },
    [AuditLogEvent.VoiceChannelStatusDelete]: { key: "voice_status_update", type: "channel" },
};

const PERMISSION_KEYS = new Set(["permissions", "allow", "deny"]);

/** The loose entry shape read here (discord.js GuildAuditLogsEntry). */
interface EntryLike {
    id: string;
    action: number;
    executorId: string | null;
    executor?: UserLike | null;
    targetId: string | null;
    target?: Record<string, unknown> | null;
    reason: string | null;
    changes: { key: string; old?: unknown; new?: unknown }[];
    extra?: Record<string, unknown> | null;
    createdAt: Date;
}

const nameOf = (t: Record<string, unknown> | null | undefined, fallback: string): string => {
    if (!t) return fallback;
    for (const k of ["name", "globalName", "username", "tag", "code", "topic"]) if (typeof t[k] === "string" && t[k]) return t[k] as string;
    return fallback;
};
const idOf = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : null);

function changesOf(raw: EntryLike["changes"]): AuditChange[] {
    const out: AuditChange[] = [];
    for (const c of raw ?? []) {
        if (PERMISSION_KEYS.has(c.key)) {
            const p = permissionChange(c.key, (c.old as string) ?? 0, (c.new as string) ?? 0);
            if (p) out.push(p);
        } else {
            out.push({ key: c.key, before: c.old ?? null, after: c.new ?? null });
        }
    }
    return out;
}

/** One audit-log entry as the parts it describes (usually one; a member update can be several). Unknown actions → []. */
export function fromAuditEntry(raw: unknown, guild: { id: string }): AuditPart[] {
    const entry = raw as EntryLike;
    const action = AUDIT_ACTIONS[entry.action];
    if (!action) return [];
    const g = guild.id;
    const extra = (entry.extra ?? {}) as Record<string, unknown>;
    const channelId = idOf(extra.channel);
    const base = {
        at: entry.createdAt ?? new Date(),
        actor: actorOf(entry.executor ?? (entry.executorId ? { id: entry.executorId } : null)),
        reason: entry.reason ?? null,
        auditEntryId: entry.id,
    };
    const tgt = (type = action.type, id = entry.targetId) => (id ? target(type, id, nameOf(entry.target, id)) : null);
    const changes = changesOf(entry.changes);

    switch (entry.action) {
        case AuditLogEvent.MemberUpdate: {
            const out: AuditPart[] = [];
            const t = tgt();
            for (const c of entry.changes ?? []) {
                const key = c.key === "nick" ? "member_nickname"
                    : c.key === "communication_disabled_until" ? (c.new ? "member_timeout" : "member_timeout_remove")
                    : c.key === "mute" ? "voice_server_mute"
                    : c.key === "deaf" ? "voice_server_deafen" : null;
                if (key) out.push(part(g, key, t, { ...base, changes: [{ key: c.key, before: c.old ?? null, after: c.new ?? null }] }));
            }
            return out;
        }
        case AuditLogEvent.MemberRoleUpdate: {
            const out: AuditPart[] = [];
            const t = tgt();
            for (const c of entry.changes ?? []) {
                if (c.key !== "$add" && c.key !== "$remove") continue;
                const roles = ((c.new as { id: string; name: string }[]) ?? []).map((r) => ({ id: r.id, name: r.name }));
                out.push(part(g, c.key === "$add" ? "member_role_add" : "member_role_remove", t, { ...base, extra: { roles }, changes: [{ key: "roles", before: null, after: roles.map((r) => r.name) }] }));
            }
            return out;
        }
        case AuditLogEvent.MemberPrune:
            return [part(g, "member_prune", null, { ...base, extra: { removed: Number(extra.removed ?? 0), days: Number(extra.days ?? 0) } })];
        case AuditLogEvent.MemberDisconnect:
            return [part(g, "voice_disconnect_by", null, { ...base, extra: { count: Number(extra.count ?? 1) } })];
        case AuditLogEvent.MemberMove:
            return [part(g, "voice_move_by", channelId ? target("channel", channelId) : null, { ...base, channelId, extra: { count: Number(extra.count ?? 1) } })];
        case AuditLogEvent.MessageDelete: {
            const t = tgt();
            return [part(g, "message_delete", t, { ...base, channelId, extra: { count: Number(extra.count ?? 1), authorId: entry.targetId }, matchKey: `${g}:message_delete:${channelId ?? "-"}:${entry.targetId ?? "-"}`, fallbackKey: `${g}:message_delete:${channelId ?? "-"}` })];
        }
        case AuditLogEvent.MessageBulkDelete:
            return [part(g, "message_bulk_delete", tgt(), { ...base, channelId: entry.targetId, extra: { count: Number(extra.count ?? 0) } })];
        case AuditLogEvent.MessagePin:
        case AuditLogEvent.MessageUnpin:
            return [part(g, action.key, tgt(), { ...base, channelId, extra: { messageId: typeof extra.messageId === "string" ? extra.messageId : null } })];
        case AuditLogEvent.InviteCreate:
        case AuditLogEvent.InviteDelete: {
            const code = String(entry.changes?.find((c) => c.key === "code")?.[entry.action === AuditLogEvent.InviteCreate ? "new" : "old"] ?? entry.targetId ?? "");
            return [part(g, action.key, code ? target("invite", code, code) : null, { ...base, changes })];
        }
        case AuditLogEvent.ChannelOverwriteCreate:
        case AuditLogEvent.ChannelOverwriteUpdate:
        case AuditLogEvent.ChannelOverwriteDelete: {
            const who = idOf(extra) ?? (typeof extra.id === "string" ? extra.id : null);
            return [part(g, action.key, tgt(), { ...base, changes, extra: { overwriteId: who, overwriteType: extra.type ?? null, overwriteName: typeof extra.name === "string" ? extra.name : null } })];
        }
        case AuditLogEvent.AutoModerationBlockMessage:
        case AuditLogEvent.AutoModerationFlagToChannel:
        case AuditLogEvent.AutoModerationUserCommunicationDisabled:
        case AuditLogEvent.AutoModerationQuarantineUser:
            return [part(g, action.key, tgt(), {
                ...base, channelId,
                extra: { rule: extra.autoModerationRuleName ?? null, trigger: extra.autoModerationRuleTriggerType ?? null },
            })];
        case AuditLogEvent.GuildUpdate:
            return [part(g, "guild_update", target("guild", g, nameOf(entry.target, g)), { ...base, changes })];
        case AuditLogEvent.VoiceChannelStatusCreate:
        case AuditLogEvent.VoiceChannelStatusDelete:
            return [part(g, "voice_status_update", tgt(), { ...base, channelId: entry.targetId, changes: [{ key: "status", before: null, after: (extra.status as string) ?? null }] })];
        default:
            return [part(g, action.key, tgt(), { ...base, changes })];
    }
}
