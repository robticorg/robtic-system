import {
    type ModalSubmitInteraction,
    EmbedBuilder,
    MessageFlags,
} from "discord.js";
import type { ComponentHandler } from "@typings/command";
import { COLORS } from "@constants";
import { UserRepository } from "@database/repositories";
import type { GuildMember } from "discord.js";
import { L } from "@utils";
const profileDisplayNameModalHandler: ComponentHandler<ModalSubmitInteraction> = {
    customId: /^profile_settings_name_modal_\d+$/,

    async run(interaction: ModalSubmitInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const userId = interaction.customId.replace("profile_settings_name_modal_", "");
        if (interaction.user.id !== userId) {
            await interaction.editReply({ content: L("This isn't your settings panel.", "هذي لوحة إعدادات شخص ثاني.") });
            return;
        }

        const name = interaction.fields.getTextInputValue("display_name").trim();

        await UserRepository.setDisplayName(userId, interaction.user.username, name);

        const member = interaction.member as GuildMember | null;
        await member?.setNickname(name.slice(0, 32)).catch(() => null);

        await interaction.editReply({
            embeds: [new EmbedBuilder().setDescription(L(`<:success:1578749069147504650> Display name updated to **${name}**.`, `<:success:1578749069147504650> تم تحديث اسمك المعروض إلى **${name}**.`)).setColor(COLORS.success)],
        });
    },
};

export default profileDisplayNameModalHandler;
