import { type GuildMember, type ModalSubmitInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import type { ComponentHandler } from "@typings/command";
import { COLORS } from "@constants";
import { hasGuildBotAdmin, isGuildOperator } from "@bot/utils/access";
import { applyBotProfile, BOT_PROFILE_MODAL_ID } from "@bot/utils/bot-profile/bot-profile-form";

import { L } from "@utils";
const botProfileModalHandler: ComponentHandler<ModalSubmitInteraction> = {
    customId: BOT_PROFILE_MODAL_ID,

    async run(interaction: ModalSubmitInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const member = interaction.member as GuildMember | null;
        if (!interaction.guild || !member || !(isGuildOperator(member) || await hasGuildBotAdmin(member))) {
            await interaction.editReply({
                embeds: [new EmbedBuilder().setDescription(L("<:close:1578748691442049164> Only server admins can change the bot's profile.", "<:close:1578748691442049164> تغيير بروفايل البوت للإدارة فقط.")).setColor(COLORS.error)],
            });
            return;
        }

        const result = await applyBotProfile(interaction.guild, interaction);
        const embed = !result.ok
            ? new EmbedBuilder().setDescription(`<:close:1578748691442049164> ${result.problem}`).setColor(COLORS.error)
            : result.changed.length
                ? new EmbedBuilder().setTitle(L("<:success:1578749069147504650> Bot profile updated", "<:success:1578749069147504650> تم تحديث بروفايل البوت")).setDescription(L(`Changed in this server: ${result.changed.join(", ")}.`, `تم التغيير في هذا السيرفر: ${result.changed.join("، ")}.`)).setColor(COLORS.success)
                : new EmbedBuilder().setDescription(L("Nothing changed.", "ما تغير شي.")).setColor(COLORS.info);

        await interaction.editReply({ embeds: [embed] });
    },
};

export default botProfileModalHandler;
