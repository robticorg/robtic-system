import type { AuditPart } from "../correlator";
import { diffFields } from "../diff";
import { part, target } from "./common";

/** Channel fields read here (discord.js GuildChannel / ThreadChannel). */
export interface ChannelLike {
    id: string;
    name: string;
    type: number;
    guildId?: string;
    guild?: { id: string };
    parentId?: string | null;
    topic?: string | null;
    nsfw?: boolean;
    rateLimitPerUser?: number | null;
    bitrate?: number | null;
    userLimit?: number | null;
    archived?: boolean | null;
    locked?: boolean | null;
    autoArchiveDuration?: number | null;
}

/** What a channel update can change that people care about (position is left out: one move shifts every channel). */
const CHANNEL_FIELDS = ["name", "topic", "nsfw", "rateLimitPerUser", "parentId", "bitrate", "userLimit", "type"];
const THREAD_FIELDS = ["name", "archived", "locked", "autoArchiveDuration", "rateLimitPerUser"];

const guildOf = (c: ChannelLike) => c.guildId ?? c.guild?.id ?? "";
const chan = (c: ChannelLike) => target("channel", c.id, c.name);

export const channelCreatePart = (c: ChannelLike): AuditPart =>
    part(guildOf(c), "channel_create", chan(c), { channelId: c.id, extra: { type: c.type, parentId: c.parentId ?? null } });

export const channelDeletePart = (c: ChannelLike): AuditPart =>
    part(guildOf(c), "channel_delete", chan(c), { extra: { type: c.type, parentId: c.parentId ?? null, topic: c.topic ?? null } });

export function channelUpdatePart(before: ChannelLike, after: ChannelLike): AuditPart | null {
    const changes = diffFields(before, after, CHANNEL_FIELDS);
    return changes.length ? part(guildOf(after), "channel_update", chan(after), { channelId: after.id, changes }) : null;
}

export const pinsUpdatePart = (c: ChannelLike): AuditPart => part(guildOf(c), "channel_pins_update", chan(c), { channelId: c.id });

export const threadCreatePart = (t: ChannelLike): AuditPart =>
    part(guildOf(t), "thread_create", target("thread", t.id, t.name), { channelId: t.parentId ?? null, extra: { parentId: t.parentId ?? null, type: t.type } });

export function threadUpdatePart(before: ChannelLike, after: ChannelLike): AuditPart | null {
    const changes = diffFields(before, after, THREAD_FIELDS);
    return changes.length ? part(guildOf(after), "thread_update", target("thread", after.id, after.name), { channelId: after.parentId ?? null, changes }) : null;
}

export const threadDeletePart = (t: ChannelLike): AuditPart =>
    part(guildOf(t), "thread_delete", target("thread", t.id, t.name), { channelId: t.parentId ?? null });
