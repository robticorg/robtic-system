import { Events, type Message } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { Logger } from "@logger";
import { grantMessageXp, isExcludedChannel, hasAllowedRole } from "../../services/community/xp";
import { logToChannel, xpGainEmbed } from "../../utils/community/activity-log";

/** Chat XP: every member message outside the server's excluded channels, from members holding an allowed role. */
export default {
    name: Events.MessageCreate,
    async execute(message: Message, client: BotClient) {
        if (message.author.bot || !message.inGuild() || !message.member) return;
        const { guild, member } = message;

        try {
            if (await isExcludedChannel(guild.id, message.channel.id)) return;
            if (!(await hasAllowedRole(guild.id, member))) return;

            const result = await grantMessageXp(message, message.content);
            if (result && result !== "queued") {
                await logToChannel(client, "xp_gain", xpGainEmbed(message.author.username, member.id, result.xp, result.leveledUp, result.newLevel), guild.id);
            }
        } catch (error) {
            Logger.error(`Message activity error: ${error}`, client.botName);
        }
    },
};
