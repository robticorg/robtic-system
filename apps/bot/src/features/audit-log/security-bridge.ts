import type { Client } from "discord.js";
import type { BotClient } from "@core/bot-client";
import type { AuditEvent } from "@typings/audit-event";
import type { SecurityEventType } from "@typings/moderation-security";
import { recordSecurityEvent } from "@bot/utils/moderation/security";
import { onAuditEvent } from "./index";

/** Audit events the existing `/security` rules count, and the rule event each one is. */
const SECURITY_EVENTS: Record<string, SecurityEventType> = {
    member_kick: "kick",
    member_ban: "ban",
    member_role_add: "role_grant",
    member_role_remove: "role_remove",
    channel_create: "channel_create",
    channel_delete: "channel_delete",
};

/** The security-rule event for an audit event, when it's one the rules count and we know who did it. */
export function securityEventFor(e: AuditEvent, botId?: string | null): { event: SecurityEventType; executorId: string; targetId: string | undefined } | null {
    const event = SECURITY_EVENTS[e.event];
    // The bot's own actions (/kick, /ban, /role) are recorded by those commands with the real moderator.
    // ...and once credited to the command's user (extra.viaBot) they are the same action: not counted twice.
    if (!event || !e.actor || (botId && e.actor.id === botId) || e.extra.viaBot === true) return null;
    return { event, executorId: e.actor.id, targetId: e.target?.id };
}

/**
 * Feeds the `/security` rules from the audit log, as the old per-event listeners did. The future security layer will
 * read the stream itself; this keeps today's rules working meanwhile.
 */
export function startSecurityBridge(client: Client): () => void {
    return onAuditEvent((e) => {
        const s = securityEventFor(e, client.user?.id);
        if (!s) return;
        const guild = client.guilds.cache.get(e.guildId);
        if (!guild) return;
        void recordSecurityEvent({ client: client as BotClient, guild, ...s, source: `audit:${e.event}`, details: e.target?.name }).catch(() => {});
    });
}
