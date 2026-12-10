import type { FeatureSubcommandHandler } from "@typings/feature";
import { buildInvitesEmbed } from "../utils/invites-view";

/** `/invites [user]` — joins, leaves, fakes and this week's joins. */
export const invites: FeatureSubcommandHandler = async (interaction, _client) => {
    await interaction.deferReply();

    const target = interaction.options.getUser("user") ?? interaction.user;
    await interaction.editReply({
        embeds: [await buildInvitesEmbed(interaction.guildId!, interaction.guild?.name ?? "this", interaction.user.id, target)],
    });
};
