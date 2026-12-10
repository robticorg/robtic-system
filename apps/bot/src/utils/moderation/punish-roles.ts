import type { GuildMember } from "discord.js";
import { MEMBER_PUNISHMENTS } from "@constants";

/**
 * Robtic's punishment-step roles (Warning … Permanent ban) are roles of Robtic's own server. In any other server they
 * don't exist, so nothing is changed there — no failing role calls.
 */
const LADDER = new Set<string>(Object.values(MEMBER_PUNISHMENTS).map(p => p.id));
const exists = (member: GuildMember, roleId: string) => member.guild.roles.cache.has(roleId);

/** Swaps the member's punishment-step role for the one their level now reaches (`null`: none). */
export async function setLevelRole(member: GuildMember, roleId: string | null): Promise<void> {
    for (const [, role] of member.roles.cache.filter(r => LADDER.has(r.id) && r.id !== roleId)) await member.roles.remove(role).catch(() => null);
    await addPunishRole(member, roleId);
}

/** Adds one punishment-step role (e.g. Permanent ban), when it exists in this server. */
export async function addPunishRole(member: GuildMember, roleId: string | null): Promise<void> {
    if (roleId && exists(member, roleId) && !member.roles.cache.has(roleId)) await member.roles.add(roleId).catch(() => null);
}

/** Takes one punishment-step role off, when the member has it. */
export async function removePunishRole(member: GuildMember, roleId: string): Promise<void> {
    if (member.roles.cache.has(roleId)) await member.roles.remove(roleId).catch(() => null);
}
