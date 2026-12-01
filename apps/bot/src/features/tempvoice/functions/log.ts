import type { Guild, GuildMember } from "discord.js";
import { collectGateway } from "@bot/features/audit-log";
import { actorOf, part, target } from "@bot/features/audit-log/map/common";

// Temp voice's events in the audit log (the Temp voice category on Robtic System's Logs page): the room is the
// target, the person who did it the actor; who it was done to goes in extra (member / to).

export type TvLogEvent = "tempvoice_open" | "tempvoice_close" | "tempvoice_rename" | "tempvoice_privacy" | "tempvoice_claim" | "tempvoice_transfer" | "tempvoice_block" | "tempvoice_kick";

export function tvLog(guild: Guild, event: TvLogEvent, room: { id: string; name: string }, by: GuildMember | null, extra: Record<string, unknown> = {}, opts: { gone?: boolean } = {}): void {
    collectGateway(() => part(guild.id, event, target("channel", room.id, room.name), {
        actor: by ? actorOf(by.user) : null,
        // A closed room no longer exists: no channel to point at.
        channelId: opts.gone ? null : room.id,
        extra,
        // Each event stands alone (two renames of one room are two lines).
        matchKey: `${guild.id}:${event}:${room.id}:${Date.now()}`,
    }));
}
