import type { AuditPart } from "../correlator";
import { diffFields, permissionChange } from "../diff";
import { part, target } from "./common";

/** Role fields read here (discord.js Role). */
export interface RoleLike {
    id: string;
    name: string;
    guild: { id: string };
    color?: number;
    hoist?: boolean;
    mentionable?: boolean;
    icon?: string | null;
    unicodeEmoji?: string | null;
    permissions: { bitfield: bigint };
}

const ROLE_FIELDS = ["name", "color", "hoist", "mentionable", "icon", "unicodeEmoji"];
const role = (r: RoleLike) => target("role", r.id, r.name);

export const roleCreatePart = (r: RoleLike): AuditPart => part(r.guild.id, "role_create", role(r));
export const roleDeletePart = (r: RoleLike): AuditPart => part(r.guild.id, "role_delete", role(r), { extra: { color: r.color ?? null } });

/** Name, look and permission changes; a position-only change (another role moved) is not logged. */
export function roleUpdatePart(before: RoleLike, after: RoleLike): AuditPart | null {
    const changes = diffFields(before, after, ROLE_FIELDS);
    const perms = permissionChange("permissions", before.permissions.bitfield, after.permissions.bitfield);
    if (perms) changes.push(perms);
    return changes.length ? part(after.guild.id, "role_update", role(after), { changes }) : null;
}
