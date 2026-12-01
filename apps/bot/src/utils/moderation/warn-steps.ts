import type { GuildMember } from "discord.js";
import type { BotClient } from "@core/bot-client";
import type { WarnStep } from "@constants/warnings";
import { L } from "@utils";

// A server's automatic action when a member reaches a number of active warnings (System dashboard → Moderation →
// Warnings). Mutes and jails go through the bot's own /mute and /jail logic (case, roles, points, DM); timeouts,
// kicks and bans are Discord's. It runs once, from the warning that reached the count, as the bot.

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

/** Runs the step and says what happened, in a line for the warning's reply (or why it couldn't). */
export async function runWarnStep(client: BotClient, guildId: string, targetId: string, targetName: string, member: GuildMember | null | undefined, step: WarnStep, count: number): Promise<string> {
    const reason = L(`Automatic: ${count} warnings`, `تلقائي: ${count} تحذيرات`);
    const botId = client.user?.id ?? "0";
    const guild = member?.guild ?? client.guilds.cache.get(guildId) ?? null;
    try {
        switch (step.action) {
            case "mute": {
                const { executeMute } = await import("@bot/commands/guild/admin/moderation/mute.command");
                await executeMute(client, guildId, targetId, targetName, reason, botId, member, step.amount! * 3_600_000);
                return L(`Muted for ${step.amount} h (${count} warnings).`, `ميوت ${step.amount} ساعة (${count} تحذيرات).`);
            }
            case "jail": {
                const { executeBan } = await import("@bot/commands/guild/admin/moderation/jail.command");
                await executeBan(client, guildId, targetId, targetName, reason, botId, member, false, step.amount!, guild as never);
                return L(`Jailed for ${step.amount} days (${count} warnings).`, `سجن ${step.amount} يوم (${count} تحذيرات).`);
            }
            case "timeout":
                if (!member) return L("Not in the server, so no timeout.", "مو موجود بالسيرفر، ما انعطى تايم أوت.");
                await member.timeout(Math.min(step.amount! * 3_600_000, MAX_TIMEOUT_MS), reason);
                return L(`Timed out for ${step.amount} h (${count} warnings).`, `تايم أوت ${step.amount} ساعة (${count} تحذيرات).`);
            case "kick":
                if (!member) return L("Not in the server, so no kick.", "مو موجود بالسيرفر، ما انطرد.");
                await member.kick(reason);
                return L(`Kicked (${count} warnings).`, `طرد (${count} تحذيرات).`);
            case "ban":
                if (!guild) return L("Couldn’t reach the server to ban.", "ما قدرت أوصل للسيرفر عشان الباند.");
                await guild.members.ban(targetId, { reason });
                return L(`Banned (${count} warnings).`, `باند (${count} تحذيرات).`);
        }
    } catch {
        return L(`The automatic ${step.action} at ${count} warnings didn’t work: check my role and permissions.`, `الإجراء التلقائي عند ${count} تحذيرات ما اشتغل: شيك رتبتي وصلاحياتي.`);
    }
}
