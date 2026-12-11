import type { GuildMember } from "discord.js";

/**
 * Whether `executor` outranks `target` in the role hierarchy.
 *
 * Discord only enforces this for the *bot*; nothing stops a moderator asking the bot to ban someone senior to them,
 * and the bot would happily comply because its own role is higher than both. So the bot enforces it for everyone who
 * asks: Administrator, a dashboard role or a whitelisted super user still can't act on someone whose highest role is
 * at or above their own. Only the server owner, who sits above every role, is exempt.
 */
export function canActOn(executor: GuildMember, target: GuildMember): boolean {
    if (executor.id === target.id) return false;
    if (target.id === executor.guild.ownerId) return false;
    if (executor.id === executor.guild.ownerId) return true;

    return executor.roles.highest.comparePositionTo(target.roles.highest) > 0;
}
