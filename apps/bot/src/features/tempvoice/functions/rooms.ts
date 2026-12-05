import { ChannelType, PermissionFlagsBits, type Guild, type GuildMember, type VoiceChannel, type VoiceState } from "discord.js";
import { nameProblem, nextRoomNumber, roomName, roomOverwrites, TV_LIMITS, type TvHub } from "@constants/temp-voice";
import { TempVoiceRepository, type ResolvedTempVoice } from "@database/repositories";
import type { ITempVoiceRoom } from "@database/models";
import { isFeatureEnabled } from "@core/features/is-feature-enabled";
import { musicBotsInGuild } from "@core/music";
import { Logger } from "@logger";
import { L } from "@utils";
import { boardMessage, boardSignature } from "../utils/board";
import { tvLog } from "./log";

// Rooms: made when a member joins a hub, kept in `tempvoicerooms`, deleted once empty for the hub's delay.
// In memory: which channels are rooms (so most voice events never touch the database), the delete timers, and the
// members a room is being made for right now (one at a time, so jumping in and out can't make two).

const CTX = "tempvoice";
const roomChannels = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const making = new Set<string>();
/** Rooms closed in the last minute: their delete event arrives after they're forgotten. */
const recentlyClosed = new Set<string>();

export const isRoomChannel = (channelId: string | null | undefined): boolean => Boolean(channelId && roomChannels.has(channelId));

/** Whether a room is being made in this server right now (its channel's create event can arrive before it's known). */
export const makingRoomIn = (guildId: string): boolean => [...making].some((k) => k.startsWith(`${guildId}:`));

/** The audit log leaves temp rooms out of the Channels log: they're the bot's own, made and deleted all day. */
export function isTempRoomEvent(c: { id: string; type?: number; guildId?: string; guild?: { id: string } }): boolean {
    if (isRoomChannel(c.id) || recentlyClosed.has(c.id)) return true;
    const guildId = c.guildId ?? c.guild?.id;
    return c.type === ChannelType.GuildVoice && Boolean(guildId && makingRoomIn(guildId));
}

const PERMS = {
    Connect: PermissionFlagsBits.Connect, ViewChannel: PermissionFlagsBits.ViewChannel, SendMessages: PermissionFlagsBits.SendMessages,
    Speak: PermissionFlagsBits.Speak, Stream: PermissionFlagsBits.Stream, MoveMembers: PermissionFlagsBits.MoveMembers,
    ManageChannels: PermissionFlagsBits.ManageChannels, ManageRoles: PermissionFlagsBits.ManageRoles,
} as const;

/** People (not bots) in a voice channel. */
const humans = (channel: VoiceChannel | null | undefined) => (channel ? channel.members.filter((m) => !m.user.bot).size : 0);

/** The room's permission overwrites from its state (owner, lock, hide, chat lock, trusted and blocked people). */
export function overwritesFor(guild: Guild, room: Pick<ITempVoiceRoom, "ownerId" | "locked" | "hidden" | "chatLocked" | "trusted" | "blocked">, s: ResolvedTempVoice) {
    return roomOverwrites({
        everyoneId: guild.roles.everyone.id, ownerId: room.ownerId, botId: guild.client.user.id, staffRoleId: s.rules.staffRoleId,
        locked: room.locked, hidden: room.hidden, chatLocked: room.chatLocked, trusted: room.trusted, blocked: room.blocked,
    })
        // A staff role or person that's no longer in the server would make Discord refuse the whole list.
        .filter((o) => o.id === guild.roles.everyone.id || guild.roles.cache.has(o.id) || guild.members.cache.has(o.id) || o.id === room.ownerId || o.id === guild.client.user.id)
        .map((o) => ({ id: o.id, allow: o.allow.map((p) => PERMS[p]), deny: o.deny.map((p) => PERMS[p]) }));
}

export async function applyOverwrites(channel: VoiceChannel, room: ITempVoiceRoom, s: ResolvedTempVoice): Promise<void> {
    await channel.permissionOverwrites.set(overwritesFor(channel.guild, room, s));
}

/** Gives the hub's owner role (if it has one) to the new owner and takes it back from the old one. */
async function moveOwnerRole(guild: Guild, hub: TvHub | undefined, from: string | null, to: string | null): Promise<void> {
    const roleId = hub?.ownerRoleId;
    if (!roleId || !guild.roles.cache.has(roleId)) return;
    if (from && from !== to) await guild.members.cache.get(from)?.roles.remove(roleId, "Temp voice: no longer owns a room").catch(() => null);
    if (to) await (guild.members.cache.get(to) ?? await guild.members.fetch(to).catch(() => null))?.roles.add(roleId, "Temp voice: owns a room").catch(() => null);
}

/** Posts a short note in a voice channel's chat (the hub's), gone after a while. */
async function notice(channel: VoiceChannel, text: string): Promise<void> {
    const m = await channel.send({ content: text, allowedMentions: { parse: ["users"] } }).catch(() => null);
    if (m) setTimeout(() => void m.delete().catch(() => null), 20_000);
}

/** A member joined a hub: checks, then their room, then they're moved into it. */
export async function makeRoom(member: GuildMember, hubChannel: VoiceChannel, hub: TvHub, s: ResolvedTempVoice): Promise<void> {
    const guild = member.guild;
    const key = `${guild.id}:${member.id}`;
    if (making.has(key)) return;
    making.add(key);
    try {
        const refuse = async (why: string) => { await member.voice.disconnect("Temp voice: can't make a room").catch(() => null); await notice(hubChannel, `<@${member.id}> ${why}`); };
        if (hub.roleIds.length && !hub.roleIds.some((r) => member.roles.cache.has(r))) return void await refuse(L("you don't have a role that can make a room here.", "ما عندك رتبة تقدر تسوي غرفة هنا."));

        // One room per member: the old one passes to someone still in it, or goes if it's empty.
        const owned = await TempVoiceRepository.ownedBy(guild.id, member.id);
        if (owned) {
            const old = guild.channels.cache.get(owned.channelId) as VoiceChannel | undefined;
            if (old && humans(old) > 0) {
                const heir = old.members.find((m) => !m.user.bot && m.id !== member.id);
                if (heir) await setOwner(old, owned, heir, s);
            } else await closeRoom(guild, owned.channelId, s);
        }

        const open = await TempVoiceRepository.openRooms(guild.id);
        if (open.length >= TV_LIMITS.rooms) return void await refuse(L(`the server has ${TV_LIMITS.rooms} rooms open, the most it can have. Try again in a bit.`, `السيرفر فيه ${TV_LIMITS.rooms} غرفة مفتوحة، وهذا الحد. جرّب بعد شوي.`));

        const pref = s.rules.remember ? await TempVoiceRepository.pref(guild.id, member.id) : null;
        const number = nextRoomNumber(open.filter((r) => r.hubId === hub.id).map((r) => r.number));
        const patterned = roomName(hub.pattern, member.displayName, number);
        const name = pref?.name && !nameProblem(pref.name, s.rules.bannedWords) ? pref.name.slice(0, TV_LIMITS.name) : patterned;
        const state = {
            ownerId: member.id, locked: Boolean(pref?.locked), hidden: Boolean(pref?.hidden), chatLocked: Boolean(pref?.chatLocked),
            trusted: pref?.trusted ?? [], blocked: pref?.blocked ?? [],
        };
        const parent = hub.categoryId && guild.channels.cache.get(hub.categoryId)?.type === ChannelType.GuildCategory ? hub.categoryId : hubChannel.parentId;
        const bitrate = Math.min(hub.bitrate * 1000, guild.maximumBitrate);

        let channel: VoiceChannel;
        try {
            channel = await guild.channels.create({
                name,
                type: ChannelType.GuildVoice,
                parent: parent ?? undefined,
                userLimit: pref?.limit ?? hub.userLimit,
                bitrate,
                permissionOverwrites: overwritesFor(guild, state as ITempVoiceRoom, s),
                reason: `Temp voice: ${member.user.username}'s room (${hub.name})`,
            });
        } catch (err) {
            Logger.warn(`Guild ${guild.id}: couldn't make a room in ${parent ?? "no category"}: ${(err as Error).message}`, CTX);
            return void await refuse(L("I couldn't make your room: I need Manage Channels, Move Members and Manage Permissions in this category.", "ما قدرت أسوي غرفتك: أحتاج صلاحيات إدارة القنوات ونقل الأعضاء وإدارة الصلاحيات في هذه الفئة."));
        }

        roomChannels.add(channel.id);
        const room = await TempVoiceRepository.create({ guildId: guild.id, channelId: channel.id, hubId: hub.id, number, ownerName: member.user.username, name, members: 0, ...state });
        const moved = await member.voice.setChannel(channel, "Temp voice: into their room").then(() => true, () => false);
        if (!moved) {
            // They left before the room was ready: it starts its delete timer like any empty room.
            await markEmpty(guild, room, s);
        } else await TempVoiceRepository.update(channel.id, { members: humans(channel), emptySince: null });
        await moveOwnerRole(guild, hub, null, member.id);
        tvLog(guild, "tempvoice_open", { id: channel.id, name }, member, { hub: hub.name });

        if (hub.boardPlacement === "room") {
            const msg = await channel.send(boardMessage(s.board.look, s.board.controls, hub)).catch((e) => { Logger.warn(`Guild ${guild.id}: board not posted: ${(e as Error).message}`, CTX); return null; });
            if (msg) await TempVoiceRepository.update(channel.id, { boardMessageId: msg.id, boardSignature: boardSignature(s.board.look, s.board.controls, hub) });
        }
    } finally {
        making.delete(key);
    }
}

/** Gives a room to someone else (Claim, Transfer, or the owner made another room). */
export async function setOwner(channel: VoiceChannel, room: ITempVoiceRoom, to: GuildMember, s: ResolvedTempVoice, how: { kind: "claim" | "transfer"; by: GuildMember | null } = { kind: "transfer", by: null }): Promise<ITempVoiceRoom> {
    const next = (await TempVoiceRepository.update(channel.id, { ownerId: to.id, ownerName: to.user.username, trusted: room.trusted.filter((id) => id !== to.id), blocked: room.blocked.filter((id) => id !== to.id) })) ?? room;
    await applyOverwrites(channel, next, s).catch(() => null);
    const hub = s.hubs.find((h) => h.id === room.hubId);
    const stillOwns = await TempVoiceRepository.ownedBy(channel.guild.id, room.ownerId);
    await moveOwnerRole(channel.guild, hub, stillOwns ? null : room.ownerId, to.id);
    if (how.kind === "claim") tvLog(channel.guild, "tempvoice_claim", channel, to, { from: room.ownerId });
    else tvLog(channel.guild, "tempvoice_transfer", channel, how.by, { from: room.ownerId, to: to.id });
    return next;
}

/** Deletes a room: the channel, its record, the owner role, and a music bot brought into it leaves. */
export async function closeRoom(guild: Guild, channelId: string, s: ResolvedTempVoice | null, why: "empty" | "owner" | "manual" = "empty", by: GuildMember | null = null): Promise<void> {
    const room = await TempVoiceRepository.room(channelId);
    cancelDelete(channelId);
    if (roomChannels.delete(channelId)) {
        recentlyClosed.add(channelId);
        setTimeout(() => recentlyClosed.delete(channelId), 60_000).unref?.();
    }
    if (!room) return;
    await TempVoiceRepository.close(channelId);
    tvLog(guild, "tempvoice_close", { id: channelId, name: room.name || (guild.channels.cache.get(channelId)?.name ?? "room") }, by, { why, hub: s?.hubs.find((h) => h.id === room.hubId)?.name ?? null }, { gone: true });
    for (const bot of musicBotsInGuild(guild.id)) if (bot.connectedChannelId === channelId) bot.leaveVoice();
    await guild.channels.cache.get(channelId)?.delete("Temp voice: the room is empty").catch(() => null);
    const hub = s?.hubs.find((h) => h.id === room.hubId);
    if (!(await TempVoiceRepository.ownedBy(guild.id, room.ownerId))) await moveOwnerRole(guild, hub, room.ownerId, null);
}

export function cancelDelete(channelId: string): void {
    const t = timers.get(channelId);
    if (t) clearTimeout(t);
    timers.delete(channelId);
}

/** The room just went empty: its delete timer starts (the hub's delay; 0 = at once). */
async function markEmpty(guild: Guild, room: ITempVoiceRoom, s: ResolvedTempVoice, since = new Date()): Promise<void> {
    await TempVoiceRepository.update(room.channelId, { members: 0, emptySince: since });
    const delay = (s.hubs.find((h) => h.id === room.hubId)?.deleteDelay ?? 0) * 1000;
    scheduleDelete(guild, room.channelId, Math.max(0, delay - (Date.now() - since.getTime())));
}

function scheduleDelete(guild: Guild, channelId: string, ms: number): void {
    cancelDelete(channelId);
    timers.set(channelId, setTimeout(() => {
        timers.delete(channelId);
        void (async () => {
            const channel = guild.channels.cache.get(channelId) as VoiceChannel | undefined;
            if (channel && humans(channel) > 0) return; // someone came back
            await closeRoom(guild, channelId, await TempVoiceRepository.settings(guild.id));
        })().catch((e) => Logger.warn(`Couldn't delete room ${channelId}: ${(e as Error).message}`, CTX));
    }, ms));
}

/** Every voice move: leaving a room may start its timer, joining a room stops it, joining a hub makes a room. */
export async function onVoiceState(oldState: VoiceState, newState: VoiceState): Promise<void> {
    if (oldState.channelId === newState.channelId) return;
    const guild = newState.guild;
    const member = newState.member ?? oldState.member;
    if (!member || member.user.bot) {
        // A bot leaving can leave a room with nobody in it; nothing else to do for bots.
        if (isRoomChannel(oldState.channelId) && humans(oldState.channel as VoiceChannel) === 0) {
            const s = await TempVoiceRepository.settings(guild.id);
            const room = await TempVoiceRepository.room(oldState.channelId!);
            if (s && room && !room.emptySince) await markEmpty(guild, room, s);
        }
        return;
    }

    if (isRoomChannel(oldState.channelId)) {
        const channel = oldState.channel as VoiceChannel | null;
        const room = await TempVoiceRepository.room(oldState.channelId!);
        const s = await TempVoiceRepository.settings(guild.id);
        if (room && s) {
            if (humans(channel) === 0) await markEmpty(guild, room, s);
            else await TempVoiceRepository.update(room.channelId, { members: humans(channel) });
        }
    }

    if (!newState.channelId) return;
    if (isRoomChannel(newState.channelId)) {
        cancelDelete(newState.channelId);
        await TempVoiceRepository.update(newState.channelId, { members: humans(newState.channel as VoiceChannel), emptySince: null });
        return;
    }

    const s = await TempVoiceRepository.settings(guild.id);
    const hub = s?.hubs.find((h) => h.joinChannelId === newState.channelId);
    if (!s || !hub || newState.channel?.type !== ChannelType.GuildVoice) return;
    if (!(await isFeatureEnabled(guild.id, "tempvoice"))) return;
    await makeRoom(member, newState.channel, hub, s);
}

/** On start: rooms deleted by hand are forgotten, empty ones get their timer again, the rest are counted. */
export async function recoverRooms(client: Guild["client"]): Promise<void> {
    let kept = 0;
    let closed = 0;
    for (const room of await TempVoiceRepository.allOpenRooms()) {
        const guild = client.guilds.cache.get(room.guildId);
        if (!guild) continue;
        const channel = guild.channels.cache.get(room.channelId) as VoiceChannel | undefined;
        if (!channel) { await TempVoiceRepository.close(room.channelId); closed++; continue; }
        roomChannels.add(room.channelId);
        const s = await TempVoiceRepository.settings(guild.id);
        if (!s) continue;
        if (humans(channel) === 0) await markEmpty(guild, room, s, room.emptySince ?? new Date());
        else await TempVoiceRepository.update(room.channelId, { members: humans(channel), emptySince: null });
        kept++;
    }
    Logger.info(`Temp voice: ${kept} room(s) kept, ${closed} gone`, CTX);
}

/** A room deleted by hand: forget it (and give back the owner role). */
export async function onChannelDeleted(guild: Guild, channelId: string): Promise<void> {
    if (!isRoomChannel(channelId)) return;
    await closeRoom(guild, channelId, await TempVoiceRepository.settings(guild.id), "manual");
}
