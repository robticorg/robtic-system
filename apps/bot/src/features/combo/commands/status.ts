import { L } from "@utils/lang-context";
import type { FeatureSubcommandHandler } from "@typings/feature";
import { buildStatusEmbed } from "../utils/combo-embeds";
import { buildComboNavRow } from "../utils/combo-components";

export const status: FeatureSubcommandHandler = async (interaction, _client) => {
    await interaction.deferReply();

    const guild = interaction.guild;

    if (!guild) {
        await interaction.editReply({ content: L("This command can only be used inside a server.", "هالأمر يشتغل بس داخل سيرفر.") });
        return;
    }

    const embed = await buildStatusEmbed(guild, {
        id: interaction.user.id,
        username: interaction.user.username,
        avatarUrl: interaction.user.displayAvatarURL({ size: 256 }),
    });

    await interaction.editReply({ embeds: [embed], components: [buildComboNavRow(interaction.user.id)] });
};
