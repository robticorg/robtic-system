import type { AuditPart } from "../correlator";
import { diffFields } from "../diff";
import { actorOf, part, target, type UserLike } from "./common";

/* ------------------------------------------------------------ invites */

export interface InviteLike { code: string; guild?: { id: string } | null; channelId?: string | null; inviter?: UserLike | null; maxUses?: number | null; maxAge?: number | null; temporary?: boolean | null }

export function invitePart(event: "invite_create" | "invite_delete", i: InviteLike): AuditPart | null {
    if (!i.guild) return null;
    return part(i.guild.id, event, target("invite", i.code, i.code), {
        actor: event === "invite_create" ? actorOf(i.inviter) : null,
        channelId: i.channelId ?? null,
        extra: { code: i.code, maxUses: i.maxUses ?? null, maxAge: i.maxAge ?? null, temporary: i.temporary ?? null },
    });
}

/** Which invite a new member used — from the invites feature, which already works it out. */
export function inviteUsedPart(guildId: string, member: { id: string; user: UserLike }, used: { code: string; inviterId: string | null; vanity?: boolean } | null): AuditPart {
    return part(guildId, "invite_used", target("member", member.id, member.user.globalName || member.user.username), {
        actor: actorOf(member.user),
        extra: { code: used?.code ?? null, inviterId: used?.inviterId ?? null, vanity: Boolean(used?.vanity) },
    });
}

/* ------------------------------------------------------------ server settings */

const GUILD_FIELDS = [
    "name", "icon", "banner", "splash", "description", "verificationLevel", "explicitContentFilter", "defaultMessageNotifications",
    "afkChannelId", "afkTimeout", "systemChannelId", "rulesChannelId", "publicUpdatesChannelId", "vanityURLCode", "preferredLocale",
    "premiumProgressBarEnabled", "mfaLevel", "nsfwLevel",
];

export function guildUpdatePart(before: { id: string; name: string }, after: { id: string; name: string }): AuditPart | null {
    const changes = diffFields(before, after, GUILD_FIELDS);
    return changes.length ? part(after.id, "guild_update", target("guild", after.id, after.name), { changes }) : null;
}

/* ------------------------------------------------------------ emoji, stickers, soundboard */

interface Named { id: string; name: string | null; guild?: { id: string } | null; guildId?: string | null }
const guildIdOf = (x: Named) => x.guild?.id ?? x.guildId ?? null;

export function expressionPart(kind: "emoji" | "sticker" | "sound", action: "create" | "delete", x: Named): AuditPart | null {
    const g = guildIdOf(x);
    return g ? part(g, `${kind}_${action}`, target(kind, x.id, x.name)) : null;
}

const UPDATE_FIELDS = { emoji: ["name"], sticker: ["name", "description", "tags"], sound: ["name", "volume", "emojiName"] } as const;

export function expressionUpdatePart(kind: "emoji" | "sticker" | "sound", before: Named, after: Named): AuditPart | null {
    const g = guildIdOf(after);
    if (!g) return null;
    const changes = diffFields(before, after, [...UPDATE_FIELDS[kind]]);
    return changes.length ? part(g, `${kind}_update`, target(kind, after.id, after.name), { changes }) : null;
}

/* ------------------------------------------------------------ scheduled events */

export interface ScheduledLike { id: string; guildId: string; name: string; description?: string | null; scheduledStartTimestamp?: number | null; status?: number; entityType?: number; channelId?: string | null }
const EVENT_FIELDS = ["name", "description", "scheduledStartTimestamp", "status", "entityType", "channelId"];

export function scheduledPart(event: "scheduled_event_create" | "scheduled_event_delete", e: ScheduledLike): AuditPart {
    return part(e.guildId, event, target("event", e.id, e.name), { channelId: e.channelId ?? null, extra: { start: e.scheduledStartTimestamp ?? null } });
}

export function scheduledUpdatePart(before: ScheduledLike | null, after: ScheduledLike): AuditPart | null {
    const changes = before ? diffFields(before, after, EVENT_FIELDS) : [];
    if (before && !changes.length) return null;
    return part(after.guildId, "scheduled_event_update", target("event", after.id, after.name), { channelId: after.channelId ?? null, changes });
}

export function scheduledUserPart(event: "scheduled_event_user_add" | "scheduled_event_user_remove", e: ScheduledLike, user: UserLike): AuditPart {
    return part(e.guildId, event, target("event", e.id, e.name), { actor: actorOf(user), matchKey: `${e.guildId}:${event}:${e.id}:${user.id}` });
}

/* ------------------------------------------------------------ AutoMod */

export interface AutoModRuleLike { id: string; name: string; guild: { id: string }; enabled: boolean; eventType?: number; triggerType?: number; creatorId?: string }
const RULE_FIELDS = ["name", "enabled", "eventType", "triggerType", "exemptRoles", "exemptChannels"];

export function automodRulePart(event: "automod_rule_create" | "automod_rule_delete", r: AutoModRuleLike): AuditPart {
    return part(r.guild.id, event, target("automod_rule", r.id, r.name), { extra: { triggerType: r.triggerType ?? null, enabled: r.enabled } });
}

export function automodRuleUpdatePart(before: AutoModRuleLike | null, after: AutoModRuleLike): AuditPart | null {
    const changes = before ? diffFields(normalizeRule(before), normalizeRule(after), RULE_FIELDS) : [];
    if (before && !changes.length) return null;
    return part(after.guild.id, "automod_rule_update", target("automod_rule", after.id, after.name), { changes });
}

/** discord.js keeps exempt roles/channels as Collections; compare their ids. */
function normalizeRule(r: AutoModRuleLike): Record<string, unknown> {
    const ids = (c: unknown) => (c && typeof (c as Map<string, unknown>).keys === "function" ? [...(c as Map<string, unknown>).keys()].sort() : []);
    const x = r as unknown as Record<string, unknown>;
    return { ...x, exemptRoles: ids(x.exemptRoles), exemptChannels: ids(x.exemptChannels) };
}

export interface AutoModExecutionLike { guild: { id: string }; action: { type: number }; ruleId: string; ruleTriggerType: number; userId: string; channelId: string | null; content: string; matchedKeyword: string | null; matchedContent: string | null }

/** Only a blocked message is paired with the gateway; alerts, timeouts and quarantine come from the audit log alone. */
export function automodExecutionPart(x: AutoModExecutionLike): AuditPart | null {
    if (x.action.type !== 1) return null; // 1 = BlockMessage
    return part(x.guild.id, "automod_block", target("member", x.userId), {
        channelId: x.channelId,
        extra: { content: x.content || null, matchedKeyword: x.matchedKeyword, matchedContent: x.matchedContent, ruleId: x.ruleId, trigger: x.ruleTriggerType },
    });
}
