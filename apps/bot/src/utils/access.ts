import { PermissionFlagsBits, type GuildMember } from "discord.js";
import type { CommandConfig } from "@typings/command";
import { STAFF_TIER_THRESHOLDS } from "@constants";
import { CommandAccessRepository, ServerConfigRepository, StaffTierRepository, SuperUserRepository } from "@database/repositories";

/**
 * Who may do what with the bot in a server. One ladder, used by every command gate (slash and prefix), the help menu
 * and the moderation shortcuts, so "who may run this" has one answer:
 *
 *   super user → guild operator → a dashboard access grant → a lead staff tier → the command's required tier →
 *   bot-admin roles (for `access: "admin"` commands).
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

/** The member's highest matching staff tier (the server's own tiers, cached). */
export async function getMemberLevel(member: GuildMember): Promise<{ level: string; score: number }> {
    const tiers = await StaffTierRepository.getCached(member.guild.id);
    let best = "Member";
    let bestScore = 0;
    for (const tier of tiers) {
        if (tier.score > bestScore && tier.roleIds.some(id => member.roles.cache.has(id))) {
            best = tier.key;
            bestScore = tier.score;
        }
    }
    return { level: best, score: bestScore };
}

async function atLeast(member: GuildMember, score: number): Promise<boolean> {
    return isGuildOperator(member) || (await getMemberLevel(member)).score >= score;
}

export const isStaff = (member: GuildMember) => atLeast(member, STAFF_TIER_THRESHOLDS.staff);
export const isManager = (member: GuildMember) => atLeast(member, STAFF_TIER_THRESHOLDS.manager);

/** A dashboard access grant for this command (by role, or by staff tier). An extra way in, never a way out. */
export async function hasCommandAccessGrant(guildId: string, commandName: string, member: GuildMember): Promise<boolean> {
    const entry = await CommandAccessRepository.getForCommand(guildId, commandName);
    if (!entry) return false;
    if (entry.allowedRoleIds.some(id => member.roles.cache.has(id))) return true;
    if (!entry.allowedCategoryKeys.length) return false;
    const tiers = await StaffTierRepository.getCached(guildId);
    return tiers.some(tier => entry.allowedCategoryKeys.includes(tier.key) && tier.roleIds.some(id => member.roles.cache.has(id)));
}

/** What the ladder says about one command: run it, refuse it, or ask whether the member is a bot admin. */
export type CommandGate = "ok" | "superUserOnly" | "noPermission" | "botAdmin";

export function commandGate(
    command: Pick<CommandConfig, "scope" | "requiredPermission" | "access">,
    who: { superUser: boolean; operator: boolean; granted: boolean; score: number },
): CommandGate {
    if (who.superUser) return "ok";
    if (command.scope === "admin") return "superUserOnly";
    if (who.operator || who.granted || who.score >= STAFF_TIER_THRESHOLDS.lead) return "ok";
    if (command.requiredPermission && who.score < command.requiredPermission) return "noPermission";
    return command.access === "admin" ? "botAdmin" : "ok";
}

/**
 * The same ladder for a moderation surface with no command behind it (the `lock`/`clear` channel shortcuts): operator,
 * a grant stored under `commandName`, a staff tier at or above `minScore`, or a bot-admin role. A raw Discord permission
 * such as ManageChannels is deliberately not a way in.
 */
export async function hasModerationAccess(member: GuildMember, commandName: string, minScore: number): Promise<boolean> {
    if (isGuildOperator(member)) return true;
    if (await hasCommandAccessGrant(member.guild.id, commandName, member)) return true;
    const { score } = await getMemberLevel(member);
    if (score >= Math.min(minScore, STAFF_TIER_THRESHOLDS.lead)) return true;
    return hasGuildBotAdmin(member);
}
