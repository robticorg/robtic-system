import type { AuditPart } from "../correlator";
import { actorOf, part, target, type UserLike } from "./common";

interface RoleLike { id: string; name: string }
interface PrimaryGuildLike { identityGuildId?: string | null; identityEnabled?: boolean | null; tag?: string | null }
/** The member fields read here (discord.js GuildMember). */
export interface MemberLike {
    id: string;
    guild: { id: string; name?: string };
    nickname: string | null;
    avatar: string | null;
    pending: boolean;
    premiumSinceTimestamp: number | null;
    communicationDisabledUntilTimestamp: number | null;
    roles: { cache: Map<string, RoleLike> };
    user: UserLike & { createdTimestamp?: number; primaryGuild?: PrimaryGuildLike | null };
    joinedTimestamp?: number | null;
}

const DAY_MS = 86_400_000;
const memberTarget = (m: MemberLike) => target("member", m.id, m.user.globalName || m.user.username);
const wearsTag = (m: MemberLike) => Boolean(m.user.primaryGuild?.identityEnabled && m.user.primaryGuild.identityGuildId === m.guild.id);

export function memberJoinPart(m: MemberLike): AuditPart {
    const created = m.user.createdTimestamp ?? null;
    return part(m.guild.id, "member_join", memberTarget(m), {
        actor: actorOf(m.user),
        extra: { accountAgeDays: created ? Math.floor((Date.now() - created) / DAY_MS) : null, isBot: Boolean(m.user.bot) },
    });
}

export function memberLeavePart(m: MemberLike): AuditPart {
    return part(m.guild.id, "member_leave", memberTarget(m), {
        actor: actorOf(m.user),
        extra: { roles: [...m.roles.cache.values()].filter((r) => r.id !== m.guild.id).map((r) => r.name), joinedAt: m.joinedTimestamp ?? null },
    });
}

/** One member update as one part per kind of change (nickname, roles, timeout, avatar, boost, screening, server tag). */
export function memberUpdateParts(before: MemberLike, after: MemberLike): AuditPart[] {
    const g = after.guild.id;
    const t = memberTarget(after);
    const out: AuditPart[] = [];
    const self = actorOf(after.user);

    if (before.nickname !== after.nickname) out.push(part(g, "member_nickname", t, { changes: [{ key: "nick", before: before.nickname, after: after.nickname }] }));

    const added = [...after.roles.cache.values()].filter((r) => !before.roles.cache.has(r.id));
    const removed = [...before.roles.cache.values()].filter((r) => !after.roles.cache.has(r.id));
    if (added.length) out.push(part(g, "member_role_add", t, { extra: { roles: added.map((r) => ({ id: r.id, name: r.name })) }, changes: [{ key: "roles", before: null, after: added.map((r) => r.name) }] }));
    if (removed.length) out.push(part(g, "member_role_remove", t, { extra: { roles: removed.map((r) => ({ id: r.id, name: r.name })) }, changes: [{ key: "roles", before: removed.map((r) => r.name), after: null }] }));

    const wasOut = (before.communicationDisabledUntilTimestamp ?? 0) > Date.now();
    const isOut = (after.communicationDisabledUntilTimestamp ?? 0) > Date.now();
    if (!wasOut && isOut) out.push(part(g, "member_timeout", t, { extra: { until: after.communicationDisabledUntilTimestamp } }));
    if (wasOut && !isOut) out.push(part(g, "member_timeout_remove", t));

    if (before.avatar !== after.avatar) out.push(part(g, "member_avatar", t, { actor: self, changes: [{ key: "avatar", before: before.avatar, after: after.avatar }] }));
    if (before.pending && !after.pending) out.push(part(g, "member_screening_pass", t, { actor: self }));
    if (!before.premiumSinceTimestamp && after.premiumSinceTimestamp) out.push(part(g, "member_boost_start", t, { actor: self }));
    if (before.premiumSinceTimestamp && !after.premiumSinceTimestamp) out.push(part(g, "member_boost_end", t, { actor: self }));
    if (!wearsTag(before) && wearsTag(after)) out.push(part(g, "member_tag_add", t, { actor: self, extra: { tag: after.user.primaryGuild?.tag ?? null } }));
    if (wearsTag(before) && !wearsTag(after)) out.push(part(g, "member_tag_remove", t, { actor: self, extra: { tag: before.user.primaryGuild?.tag ?? null } }));
    return out;
}

/** A username / display name change, once per server the bot shares with the user. */
export function usernameParts(before: UserLike, after: UserLike, guildIds: string[]): AuditPart[] {
    const changes = [
        ...(before.username !== after.username ? [{ key: "username", before: before.username ?? null, after: after.username ?? null }] : []),
        ...(before.globalName !== after.globalName ? [{ key: "global_name", before: before.globalName ?? null, after: after.globalName ?? null }] : []),
    ];
    if (!changes.length) return [];
    return guildIds.map((g) => part(g, "member_username", target("member", after.id, after.globalName || after.username), { actor: actorOf(after), changes }));
}
