import type { GuildMember } from "discord.js";
import { XPSettingsRepository } from "@database/repositories/XPSettingsRepository";
import { Logger } from "@logger";
import { XP_CONFIG } from "@constants";

export async function hasAllowedRole(guildId: string, member: GuildMember): Promise<boolean> {
    const settings = await XPSettingsRepository.get(guildId);
    if (!settings || settings.allowedRoles.length === 0) return true;
    return member.roles.cache.some(r => settings.allowedRoles.includes(r.id));
}

const CTX = "community:xp";

/** A channel where neither chat XP nor the real-message counter is read at all. */
export async function isExcludedChannel(guildId: string, channelId: string): Promise<boolean> {
    const settings = await XPSettingsRepository.get(guildId);
    if (!settings) return false;
    const result = settings.excludedChannels.includes(channelId);
    if (result) Logger.debug(`Channel ${channelId} is excluded from XP/messages`, CTX);
    return result;
}

export function isOnXPCooldown(lastGrant: Date): boolean {
    return Date.now() - lastGrant.getTime() < XP_CONFIG.cooldownMs;
}

export function randomXP(): number {
    return Math.floor(Math.random() * (XP_CONFIG.maxPerMessage - XP_CONFIG.minPerMessage + 1)) + XP_CONFIG.minPerMessage;
}
