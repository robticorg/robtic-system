import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type User,
} from "discord.js";
import type { ComponentHandler } from "@typings/command";
import { COLORS } from "@constants";
import { UserRepository } from "@database/repositories";
import { L } from "@utils";

const NOT_YOURS = () => L("This isn't your settings panel.", "هذي لوحة إعدادات شخص ثاني.");

/**
 * The profile settings buttons: display name and privacy. The bot's language is the server's (dashboard → General),
 * so there is no language button here any more.
 */
export function buildProfileSettingsRow(userId: string, privateProfile: boolean): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`profile_settings_edit_name_${userId}`)
            .setLabel(L("Edit Display Name", "غيّر الاسم المعروض"))
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(`profile_settings_privacy_${userId}`)
            .setLabel(privateProfile ? L("Private Profile: On", "الخصوصية: شغالة") : L("Private Profile: Off", "الخصوصية: متوقفة"))
            .setEmoji(privateProfile ? "<:lock:1578748860254388305>" : "<:padlockunlocked:1578748903275102351>")
            .setStyle(privateProfile ? ButtonStyle.Success : ButtonStyle.Secondary),
    );
}

export async function buildSettingsEmbed(user: User): Promise<EmbedBuilder> {
    const displayName = await UserRepository.getDisplayName(user.id);
    const privateProfile = await UserRepository.getPrivateProfile(user.id);
    return new EmbedBuilder()
        .setTitle(`<:setting:1578749030282821693> ${L(`Settings ${user.username}`, `إعدادات ${user.username}`)}`)
        .addFields(
            { name: L("Display Name", "الاسم المعروض"), value: displayName ?? L("Not set (using your Discord username)", "غير محدد (نستخدم يوزرك بديسكورد)"), inline: true },
            { name: L("Private Profile", "خصوصية البروفايل"), value: privateProfile ? L("On — others only see limited info", "شغالة — الباقي يشوفون معلومات محدودة بس") : L("Off — others see your full profile", "متوقفة — الباقي يشوفون بروفايلك كامل"), inline: true },
        )
        .setColor(COLORS.default);
}

export const profileSettingsPrivacyHandler: ComponentHandler<ButtonInteraction> = {
    customId: /^profile_settings_privacy_\d+$/,

    async run(interaction: ButtonInteraction) {
        const userId = interaction.customId.replace("profile_settings_privacy_", "");
        if (interaction.user.id !== userId) {
            await interaction.reply({ content: NOT_YOURS(), flags: MessageFlags.Ephemeral }).catch(() => null);
            return;
        }

        const newValue = !(await UserRepository.getPrivateProfile(userId));
        await UserRepository.setPrivateProfile(userId, interaction.user.username, newValue);

        await interaction.update({ embeds: [await buildSettingsEmbed(interaction.user)], components: [buildProfileSettingsRow(userId, newValue)] });
    },
};

export const profileSettingsEditNameHandler: ComponentHandler<ButtonInteraction> = {
    customId: /^profile_settings_edit_name_\d+$/,

    async run(interaction: ButtonInteraction) {
        const userId = interaction.customId.replace("profile_settings_edit_name_", "");
        if (interaction.user.id !== userId) {
            await interaction.reply({ content: NOT_YOURS(), flags: MessageFlags.Ephemeral }).catch(() => null);
            return;
        }

        await interaction.showModal(
            new ModalBuilder()
                .setCustomId(`profile_settings_name_modal_${userId}`)
                .setTitle(L("Edit display name", "تعديل الاسم"))
                .addComponents(
                    new ActionRowBuilder<TextInputBuilder>().addComponents(
                        new TextInputBuilder()
                            .setCustomId("display_name")
                            .setLabel(L("Display name", "الاسم"))
                            .setStyle(TextInputStyle.Short)
                            .setRequired(true)
                            .setMaxLength(32)
                            .setPlaceholder(L("How the bot should call you", "كيف يناديك البوت")),
                    ),
                ),
        );
    },
};

