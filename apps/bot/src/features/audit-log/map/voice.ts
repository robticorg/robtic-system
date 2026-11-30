import type { AuditActor } from "@typings/audit-event";
import type { AuditPart } from "../correlator";
import { actorOf, part, target, type UserLike } from "./common";

/** Voice state fields read here (discord.js VoiceState). */
export interface VoiceLike {
    id: string;
    guild: { id: string };
    channelId: string | null;
    serverMute: boolean | null;
    serverDeaf: boolean | null;
    selfMute: boolean | null;
    selfDeaf: boolean | null;
    streaming: boolean | null;
    selfVideo: boolean | null;
    member?: { user: UserLike } | null;
}

/** One voice state change as one part per kind: join / leave / move, server and self mute/deafen, stream, camera. */
export function voiceParts(before: VoiceLike, after: VoiceLike): AuditPart[] {
    const g = after.guild.id;
    const user = after.member?.user ?? before.member?.user;
    if (user?.bot) return [];
    const t = target("member", after.id, user?.globalName || user?.username);
    const self = actorOf(user ?? { id: after.id });
    const out: AuditPart[] = [];
    const flag = (event: string, key: keyof VoiceLike, actor: AuditActor | null = self) => {
        if (Boolean(before[key]) !== Boolean(after[key]) && before.channelId && after.channelId) {
            out.push(part(g, event, t, { actor, channelId: after.channelId, changes: [{ key, before: Boolean(before[key]), after: Boolean(after[key]) }] }));
        }
    };

    if (!before.channelId && after.channelId) out.push(part(g, "voice_join", t, { actor: self, channelId: after.channelId }));
    else if (before.channelId && !after.channelId) out.push(part(g, "voice_leave", t, { actor: self, channelId: before.channelId }));
    else if (before.channelId && after.channelId && before.channelId !== after.channelId) {
        out.push(part(g, "voice_move", t, { actor: self, channelId: after.channelId, changes: [{ key: "channel", before: before.channelId, after: after.channelId }] }));
    }
    // Server mute / deafen are done by a moderator: the audit entry supplies who.
    flag("voice_server_mute", "serverMute", null);
    flag("voice_server_deafen", "serverDeaf", null);
    flag("voice_self_mute", "selfMute");
    flag("voice_self_deafen", "selfDeaf");
    flag("voice_stream", "streaming");
    flag("voice_camera", "selfVideo");
    return out;
}

/** Stage instance fields read here. */
export interface StageLike { id: string; guildId: string; channelId: string; topic: string }

export const stagePart = (event: "stage_create" | "stage_delete", s: StageLike): AuditPart =>
    part(s.guildId, event, target("stage", s.id, s.topic), { channelId: s.channelId });

export function stageUpdatePart(before: StageLike | null, after: StageLike): AuditPart | null {
    if (before && before.topic === after.topic) return null;
    return part(after.guildId, "stage_update", target("stage", after.id, after.topic), { channelId: after.channelId, changes: [{ key: "topic", before: before?.topic ?? null, after: after.topic }] });
}
