import { PermissionFlagsBits, type GuildMember } from "discord.js";
import type { CommandConfig } from "@typings/command";
import { CommandAccessRepository, ServerConfigRepository, SuperUserRepository } from "@database/repositories";

/**
 * Who may do what with the bot in a server. One ladder, used by every command gate (slash and prefix), the help menu
 * and the moderation shortcuts, so "who may run this" has one answer:
 *
 *   super user → guild operator → a role allowed for this command on the dashboard → the command's Discord permission
 *   → bot-admin roles (for `access: "admin"` commands).
 *
 * Running a command is not the same as being allowed to use it on someone: the role order (canActOn) is checked
 * separately, and nobody skips it except the server owner.
 */

/**
 * Whoever operates the bot in *this* server: its owner, anyone holding Discord's Administrator permission, or a
 * whitelisted super user (/whitelist). Synchronous on purpose: several callers sit in hot moderation paths.
 */
export function isGuildOperator(member: GuildMember): boolean {
    if (member.id === member.guild.ownerId) return true;
    if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
    return SuperUserRepository.isWhitelistedCached(member.id);
}

/** Discord's Administrator permission, or a bot-admin role set on the dashboard. */
export async function hasGuildBotAdmin(member: GuildMember): Promise<boolean> {
    if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
    const roleIds = await ServerConfigRepository.getBotAdminRolesCached(member.guild.id);
    return roleIds.some(id => member.roles.cache.has(id));
}

/**
 * A senior moderator: an operator or a bot-admin role. They punish without proof or approval, decide junior
 * moderators' requests, and their profiles are hidden from members.
 */
export async function isSeniorModerator(member: GuildMember): Promise<boolean> {
    return isGuildOperator(member) || await hasGuildBotAdmin(member);
}

/** A role allowed for this command on the dashboard. An extra way in, never a way out. */
export async function hasCommandAccessGrant(guildId: string, commandName: string, member: GuildMember): Promise<boolean> {
    const entry = await CommandAccessRepository.getForCommand(guildId, commandName);
    if (!entry) return false;
    return entry.allowedRoleIds.some(id => member.roles.cache.has(id));
}

/** Whether the member holds the Discord permission a command asks for (true when it asks for none). */
export function hasCommandPermission(member: GuildMember | null, command: Pick<CommandConfig, "permission">): boolean {
    if (!command.permission) return true;
    return Boolean(member?.permissions.has(command.permission));
}

/** What the ladder says about one command: run it, refuse it, or ask whether the member is a bot admin. */
export type CommandGate = "ok" | "superUserOnly" | "noPermission" | "botAdmin";

export function commandGate(
    command: Pick<CommandConfig, "scope" | "permission" | "access">,
    who: { superUser: boolean; operator: boolean; granted: boolean; hasPermission: boolean },
): CommandGate {
    if (who.superUser) return "ok";
    if (command.scope === "admin") return "superUserOnly";
    if (who.operator || who.granted) return "ok";
    if (command.permission && !who.hasPermission) return "noPermission";
    return command.access === "admin" ? "botAdmin" : "ok";
}

/**
 * The same ladder for a moderation surface with no command behind it (the `lock`/`clear` channel shortcuts): operator,
 * a dashboard role stored under `commandName`, the Discord `permission`, or a bot-admin role.
 */
export async function hasModerationAccess(member: GuildMember, commandName: string, permission: bigint): Promise<boolean> {
    if (isGuildOperator(member)) return true;
    if (await hasCommandAccessGrant(member.guild.id, commandName, member)) return true;
    if (member.permissions.has(permission)) return true;
    return hasGuildBotAdmin(member);
}
