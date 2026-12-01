import { Events } from "discord.js";
import type { EventConfig } from "@typings/event";
import { collectAudit, collectGateway } from "@bot/features/audit-log";
import { fromAuditEntry } from "@bot/features/audit-log/map/audit-entry";
import { channelCreatePart, channelDeletePart, channelUpdatePart, pinsUpdatePart, threadCreatePart, threadDeletePart, threadUpdatePart, type ChannelLike } from "@bot/features/audit-log/map/channels";
import { roleCreatePart, roleDeletePart, roleUpdatePart, type RoleLike } from "@bot/features/audit-log/map/roles";
import { memberJoinPart, memberLeavePart, memberUpdateParts, usernameParts, type MemberLike } from "@bot/features/audit-log/map/members";
import { bulkDeletePart, messageDeletePart, messageUpdatePart, type MessageLike } from "@bot/features/audit-log/map/messages";
import { BULK_REDIS_TIMEOUT_MS, buildDeletedPage, copyKey, newPageId, readCopies, toSavedMessage, type CopyMessageLike } from "@bot/features/audit-log/message-copy";
import { isFeatureEnabled } from "@core/features";
import { getRedis, isRedisConfigured } from "@queue";
import type { SavedMessage } from "@typings/deleted-messages";
import { stagePart, stageUpdatePart, voiceParts, type StageLike, type VoiceLike } from "@bot/features/audit-log/map/voice";
import {
    automodExecutionPart, automodRulePart, automodRuleUpdatePart, expressionPart, expressionUpdatePart, guildUpdatePart, invitePart,
    scheduledPart, scheduledUpdatePart, scheduledUserPart,
    type AutoModExecutionLike, type AutoModRuleLike, type InviteLike, type ScheduledLike,
} from "@bot/features/audit-log/map/server";
import { part, target } from "@bot/features/audit-log/map/common";
import { isTempRoomEvent } from "@bot/features/tempvoice/functions/rooms";

/**
 * Every server event the audit log records (see `libs/constants/src/audit-catalog.ts`). Each listener only maps the
 * Discord object to a part and hands it over — no awaiting, no Discord calls — so it costs nothing on the hot path.
 */
const as = <T>(x: unknown) => x as T;

/** Waits at most `ms` for `p`; `fallback` when it is late or fails. The timer never keeps the process up. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<T>((r) => { timer = setTimeout(() => r(fallback), ms); (timer as { unref?: () => void }).unref?.(); });
    return Promise.race([p.catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

/**
 * A bulk delete: the deleted messages from the Redis copies (3 days) or, failing that, discord.js's cache, as one page.
 * Only for servers with Logging on (others get the count alone). Redis gets BULK_REDIS_TIMEOUT_MS, well inside the
 * correlation window, so a slow Redis never splits the event from its audit entry. Never throws: at worst the event
 * is logged with its count and no page.
 */
async function bulkDeleteEvent(messages: { id: string }[], channel: { id: string; guildId: string; name?: string | null; guild?: { name: string; iconURL(): string | null } }): Promise<void> {
    const ids = messages.map((m) => m.id);
    try {
        const [logging, copies] = await Promise.all([
            within(isFeatureEnabled(channel.guildId, "logging"), BULK_REDIS_TIMEOUT_MS, true),
            isRedisConfigured() ? within(readCopies(getRedis(), channel.id, ids), BULK_REDIS_TIMEOUT_MS, new Map<string, SavedMessage>()) : Promise.resolve(new Map<string, SavedMessage>()),
        ]);
        if (!logging) {
            collectGateway(() => bulkDeletePart(channel.guildId, channel.id, null, [], ids.length));
            return;
        }
        const cached = new Map<string, SavedMessage>();
        for (const m of messages) {
            const like = as<CopyMessageLike>(m);
            if (!like.partial && !like.author?.bot) cached.set(m.id, toSavedMessage(like));
        }
        // Bots' own messages are left out of the page (as from the message log), and out of its count.
        const botIds = new Set(messages.filter((m) => as<CopyMessageLike>(m).author?.bot).map((m) => m.id));
        const wanted = ids.filter((id) => !botIds.has(id));
        collectGateway(() => {
            const { page, authors } = buildDeletedPage({
                id: newPageId(),
                guild: { id: channel.guildId, name: channel.guild?.name ?? null, iconUrl: channel.guild?.iconURL() ?? null },
                channel: { id: channel.id, name: channel.name ?? null },
                deletedIds: wanted,
                copies,
                cached,
            });
            return bulkDeletePart(channel.guildId, channel.id, page, authors, ids.length);
        });
        if (isRedisConfigured() && ids.length) void getRedis().del(ids.map((id) => copyKey(channel.id, id))).catch(() => {});
    } catch {
        collectGateway(() => bulkDeletePart(channel.guildId, channel.id, null, [], ids.length));
    }
}

export default [
    // Temp voice rooms are left out (the bot's own channels, made and deleted all day): its reasons start "Temp voice:".
    { name: Events.GuildAuditLogEntryCreate, execute: (entry, guild) => collectAudit(() => (entry.reason?.startsWith("Temp voice:") ? [] : fromAuditEntry(entry, guild))) } satisfies EventConfig<Events.GuildAuditLogEntryCreate>,

    // Channels and threads
    { name: Events.ChannelCreate, execute: (c) => { if (!isTempRoomEvent(c)) collectGateway(() => channelCreatePart(as<ChannelLike>(c))); } } satisfies EventConfig<Events.ChannelCreate>,
    { name: Events.ChannelDelete, execute: (c) => { if (!c.isDMBased() && !isTempRoomEvent(c)) collectGateway(() => channelDeletePart(as<ChannelLike>(c))); } } satisfies EventConfig<Events.ChannelDelete>,
    { name: Events.ChannelUpdate, execute: (a, b) => { if (!b.isDMBased() && !isTempRoomEvent(b)) collectGateway(() => channelUpdatePart(as<ChannelLike>(a), as<ChannelLike>(b))); } } satisfies EventConfig<Events.ChannelUpdate>,
    { name: Events.ChannelPinsUpdate, execute: (c) => { if (!c.isDMBased()) collectGateway(() => pinsUpdatePart(as<ChannelLike>(c))); } } satisfies EventConfig<Events.ChannelPinsUpdate>,
    { name: Events.ThreadCreate, execute: (t, created) => { if (created) collectGateway(() => threadCreatePart(as<ChannelLike>(t))); } } satisfies EventConfig<Events.ThreadCreate>,
    { name: Events.ThreadUpdate, execute: (a, b) => collectGateway(() => threadUpdatePart(as<ChannelLike>(a), as<ChannelLike>(b))) } satisfies EventConfig<Events.ThreadUpdate>,
    { name: Events.ThreadDelete, execute: (t) => collectGateway(() => threadDeletePart(as<ChannelLike>(t))) } satisfies EventConfig<Events.ThreadDelete>,

    // Roles
    { name: Events.GuildRoleCreate, execute: (r) => collectGateway(() => roleCreatePart(as<RoleLike>(r))) } satisfies EventConfig<Events.GuildRoleCreate>,
    { name: Events.GuildRoleDelete, execute: (r) => collectGateway(() => roleDeletePart(as<RoleLike>(r))) } satisfies EventConfig<Events.GuildRoleDelete>,
    { name: Events.GuildRoleUpdate, execute: (a, b) => collectGateway(() => roleUpdatePart(as<RoleLike>(a), as<RoleLike>(b))) } satisfies EventConfig<Events.GuildRoleUpdate>,

    // Members and moderation
    { name: Events.GuildMemberAdd, execute: (m) => collectGateway(() => memberJoinPart(as<MemberLike>(m))) } satisfies EventConfig<Events.GuildMemberAdd>,
    { name: Events.GuildMemberRemove, execute: (m) => collectGateway(() => memberLeavePart(as<MemberLike>(m))) } satisfies EventConfig<Events.GuildMemberRemove>,
    { name: Events.GuildMemberUpdate, execute: (a, b) => { if (!a.partial) collectGateway(() => memberUpdateParts(as<MemberLike>(a), as<MemberLike>(b))); } } satisfies EventConfig<Events.GuildMemberUpdate>,
    {
        name: Events.UserUpdate,
        execute: (a, b, client) => {
            if (a.partial) return;
            const guilds = client.guilds.cache.filter((g) => g.members.cache.has(b.id)).map((g) => g.id);
            collectGateway(() => usernameParts(a, b, guilds));
        },
    } satisfies EventConfig<Events.UserUpdate>,
    { name: Events.GuildBanAdd, execute: (ban) => collectGateway(() => part(ban.guild.id, "member_ban", target("member", ban.user.id, ban.user.username), { extra: { userIsBot: ban.user.bot } })) } satisfies EventConfig<Events.GuildBanAdd>,
    { name: Events.GuildBanRemove, execute: (ban) => collectGateway(() => part(ban.guild.id, "member_unban", target("member", ban.user.id, ban.user.username))) } satisfies EventConfig<Events.GuildBanRemove>,

    // Messages
    { name: Events.MessageDelete, execute: (m) => collectGateway(() => messageDeletePart(as<MessageLike>(m))) } satisfies EventConfig<Events.MessageDelete>,
    {
        name: Events.MessageBulkDelete,
        execute: (messages, channel) => void bulkDeleteEvent([...messages.values()], channel),
    } satisfies EventConfig<Events.MessageBulkDelete>,
    { name: Events.MessageUpdate, execute: (a, b) => collectGateway(() => messageUpdatePart(as<MessageLike>(a), as<MessageLike>(b))) } satisfies EventConfig<Events.MessageUpdate>,

    // Voice and stages
    { name: Events.VoiceStateUpdate, execute: (a, b) => collectGateway(() => voiceParts(as<VoiceLike>(a), as<VoiceLike>(b))) } satisfies EventConfig<Events.VoiceStateUpdate>,
    { name: Events.StageInstanceCreate, execute: (s) => collectGateway(() => stagePart("stage_create", as<StageLike>(s))) } satisfies EventConfig<Events.StageInstanceCreate>,
    { name: Events.StageInstanceUpdate, execute: (a, b) => collectGateway(() => stageUpdatePart(as<StageLike | null>(a), as<StageLike>(b))) } satisfies EventConfig<Events.StageInstanceUpdate>,
    { name: Events.StageInstanceDelete, execute: (s) => collectGateway(() => stagePart("stage_delete", as<StageLike>(s))) } satisfies EventConfig<Events.StageInstanceDelete>,

    // Invites and server
    { name: Events.InviteCreate, execute: (i) => collectGateway(() => invitePart("invite_create", as<InviteLike>(i))) } satisfies EventConfig<Events.InviteCreate>,
    { name: Events.InviteDelete, execute: (i) => collectGateway(() => invitePart("invite_delete", as<InviteLike>(i))) } satisfies EventConfig<Events.InviteDelete>,
    { name: Events.GuildUpdate, execute: (a, b) => collectGateway(() => guildUpdatePart(a, b)) } satisfies EventConfig<Events.GuildUpdate>,

    // Emoji, stickers, soundboard
    { name: Events.GuildEmojiCreate, execute: (e) => collectGateway(() => expressionPart("emoji", "create", e)) } satisfies EventConfig<Events.GuildEmojiCreate>,
    { name: Events.GuildEmojiDelete, execute: (e) => collectGateway(() => expressionPart("emoji", "delete", e)) } satisfies EventConfig<Events.GuildEmojiDelete>,
    { name: Events.GuildEmojiUpdate, execute: (a, b) => collectGateway(() => expressionUpdatePart("emoji", a, b)) } satisfies EventConfig<Events.GuildEmojiUpdate>,
    { name: Events.GuildStickerCreate, execute: (s) => collectGateway(() => expressionPart("sticker", "create", s)) } satisfies EventConfig<Events.GuildStickerCreate>,
    { name: Events.GuildStickerDelete, execute: (s) => collectGateway(() => expressionPart("sticker", "delete", s)) } satisfies EventConfig<Events.GuildStickerDelete>,
    { name: Events.GuildStickerUpdate, execute: (a, b) => collectGateway(() => expressionUpdatePart("sticker", a, b)) } satisfies EventConfig<Events.GuildStickerUpdate>,
    { name: Events.GuildSoundboardSoundCreate, execute: (s) => collectGateway(() => expressionPart("sound", "create", as<{ id: string; name: string; guildId: string }>({ ...s, id: s.soundId }))) } satisfies EventConfig<Events.GuildSoundboardSoundCreate>,
    {
        name: Events.GuildSoundboardSoundUpdate,
        execute: (a, b) => collectGateway(() => expressionUpdatePart("sound", as<never>({ ...(a ?? {}), id: b.soundId }), as<never>({ ...b, id: b.soundId }))),
    } satisfies EventConfig<Events.GuildSoundboardSoundUpdate>,
    {
        name: Events.GuildSoundboardSoundDelete,
        execute: (s) => collectGateway(() => expressionPart("sound", "delete", as<never>({ id: s.soundId, name: "name" in s ? s.name : null, guildId: s.guildId }))),
    } satisfies EventConfig<Events.GuildSoundboardSoundDelete>,

    // Scheduled events
    { name: Events.GuildScheduledEventCreate, execute: (e) => collectGateway(() => scheduledPart("scheduled_event_create", as<ScheduledLike>(e))) } satisfies EventConfig<Events.GuildScheduledEventCreate>,
    { name: Events.GuildScheduledEventDelete, execute: (e) => collectGateway(() => scheduledPart("scheduled_event_delete", as<ScheduledLike>(e))) } satisfies EventConfig<Events.GuildScheduledEventDelete>,
    { name: Events.GuildScheduledEventUpdate, execute: (a, b) => collectGateway(() => scheduledUpdatePart(as<ScheduledLike | null>(a), as<ScheduledLike>(b))) } satisfies EventConfig<Events.GuildScheduledEventUpdate>,
    { name: Events.GuildScheduledEventUserAdd, execute: (e, u) => collectGateway(() => scheduledUserPart("scheduled_event_user_add", as<ScheduledLike>(e), u)) } satisfies EventConfig<Events.GuildScheduledEventUserAdd>,
    { name: Events.GuildScheduledEventUserRemove, execute: (e, u) => collectGateway(() => scheduledUserPart("scheduled_event_user_remove", as<ScheduledLike>(e), u)) } satisfies EventConfig<Events.GuildScheduledEventUserRemove>,

    // AutoMod
    { name: Events.AutoModerationRuleCreate, execute: (r) => collectGateway(() => automodRulePart("automod_rule_create", as<AutoModRuleLike>(r))) } satisfies EventConfig<Events.AutoModerationRuleCreate>,
    { name: Events.AutoModerationRuleDelete, execute: (r) => collectGateway(() => automodRulePart("automod_rule_delete", as<AutoModRuleLike>(r))) } satisfies EventConfig<Events.AutoModerationRuleDelete>,
    { name: Events.AutoModerationRuleUpdate, execute: (a, b) => collectGateway(() => automodRuleUpdatePart(as<AutoModRuleLike | null>(a), as<AutoModRuleLike>(b))) } satisfies EventConfig<Events.AutoModerationRuleUpdate>,
    { name: Events.AutoModerationActionExecution, execute: (x) => collectGateway(() => automodExecutionPart(as<AutoModExecutionLike>(x))) } satisfies EventConfig<Events.AutoModerationActionExecution>,
];
