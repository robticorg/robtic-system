import { SlashCommandBuilder, type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, ChannelType } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { COLORS } from "@constants";
import { ServerConfigRepository } from "@database/repositories";

import { L } from "@utils";
export default {
    scope: "guild",
    category: "Configuration",
    data: new SlashCommandBuilder()
        .setName("set-commands-channel")
        .setDescription("Set the channel where only bot commands are allowed")
        .addChannelOption(opt =>
            opt.setName("channel").setDescription("The commands-only channel").addChannelTypes(ChannelType.GuildText).setRequired(true)
        ),

    requiredPermission: 100,

    async run(interaction: ChatInputCommandInteraction, _client: BotClient) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const channel = interaction.options.getChannel("channel", true);
        await ServerConfigRepository.setCommandsChannel(interaction.guildId!, channel.id);

        await interaction.editReply({
            embeds: [new EmbedBuilder()
                .setTitle(L("<:success:1578749069147504650> Commands channel set", "<:success:1578749069147504650> تم ضبط روم الأوامر"))
                .setColor(COLORS.success)
                .setDescription(L(`Non-command messages in <#${channel.id}> will now be removed automatically. Any message starting with a symbol (this bot's or another bot's prefix) is left alone.`, `رسائل غير الأوامر في <#${channel.id}> بتنحذف تلقائياً. أي رسالة تبدأ برمز (بادئة هذا البوت أو بوت ثاني) تبقى.`))],
        });
    },
};
