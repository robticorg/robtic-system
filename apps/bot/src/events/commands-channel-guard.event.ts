import { Events, type Message } from "discord.js";
import { ServerConfigRepository } from "@database/repositories";
import { looksLikeCommand, L } from "@utils";
import { STREAK_CONFIG } from "@constants";
import { handleError, BotError } from "@core/handlers";

export default {
    name: Events.MessageCreate,

    async execute(message: Message) {
        if (message.author.bot || message.webhookId) return;
        if (!message.guild) return;

        try {
            const commandsChannelId = await ServerConfigRepository.getCommandsChannel(message.guild.id);
            if (!commandsChannelId || message.channel.id !== commandsChannelId) return;
            if (looksLikeCommand(message.content)) return;

            await message.delete().catch(() => null);
            if (!message.channel.isSendable()) return;

            const notice = await message.channel.send({ content: L(`${`<@${message.author.id}>`} please use commands only in this channel.`, `${`<@${message.author.id}>`} استخدم الأوامر بس في هالتشانل.`) }).catch(() => null);
            if (!notice) return;

            setTimeout(() => {
                notice.delete().catch(() => null);
            }, STREAK_CONFIG.autoDeleteMs);
        } catch (err) {
            handleError(new BotError(`Failed to process commands-channel guard: ${err}`, "EVENT"), "main/commands-channel-guard");
        }
    },
};
