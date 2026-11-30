import type { AuditActor, AuditTarget } from "@typings/audit-event";
import type { AuditPart } from "../correlator";

/** The loose user shape every mapper reads (discord.js User, or the API's user object). */
export interface UserLike { id: string; username?: string | null; globalName?: string | null; bot?: boolean | null }

export const actorOf = (u: UserLike | null | undefined): AuditActor | null =>
    u ? { id: u.id, name: u.globalName || u.username || u.id, isBot: Boolean(u.bot) } : null;

export const target = (type: string, id: string, name?: string | null): AuditTarget => ({ type, id, name: name || id });

/** A part with the usual defaults; `matchKey` is `<guild>:<event>:<targetId>` unless given. */
export function part(guildId: string, event: string, tgt: AuditTarget | null, over: Partial<AuditPart> = {}): AuditPart {
    return {
        guildId,
        event,
        at: new Date(),
        actor: null,
        target: tgt,
        channelId: null,
        changes: [],
        reason: null,
        auditEntryId: null,
        extra: {},
        matchKey: `${guildId}:${event}:${tgt?.id ?? "-"}`,
        ...over,
    };
}
