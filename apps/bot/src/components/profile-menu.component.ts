import { StringSelectMenuInteraction, MessageFlags, type GuildMember } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { UserRepository } from "@database/repositories";
import type { ComponentHandler } from "@typings/command";
import { canSeeStaffViews, profileMenu, renderProfileView, type ProfileView } from "@bot/utils/profile/profile-view";
import { buildProfileSettingsRow, buildSettingsEmbed } from "./profile-settings-buttons.component";
import { L } from "@utils";

/**
 * The /profile menu: swaps the card for another view in the same message. Staff view and History are checked again
 * here (a menu can be replayed), and Settings is the profile's owner only.
 */
export const profileMenuHandler: ComponentHandler<StringSelectMenuInteraction> = {
    customId: /^profile_menu_\d+$/,

    async run(interaction: StringSelectMenuInteraction, client: BotClient) {
        const targetId = interaction.customId.replace("profile_menu_", "");
        const selected = interaction.values[0] as ProfileView;
        const guild = interaction.guild!;
        const isSelf = interaction.user.id === targetId;
        const staff = await canSeeStaffViews(interaction.member as GuildMember | null);

        if (selected === "settings") {
            if (!isSelf) {
                await interaction.deferUpdate();
                return;
            }
            const privateProfile = await UserRepository.getPrivateProfile(targetId);
            await interaction.update({
                embeds: [await buildSettingsEmbed(interaction.user)],
                files: [],
                attachments: [],
                components: [buildProfileSettingsRow(targetId, privateProfile)],
            });
            return;
        }
        if ((selected === "staff" || selected === "history") && !staff) {
            await interaction.reply({ content: L("Only staff can see that.", "هذا للإدارة بس."), flags: MessageFlags.Ephemeral });
            return;
        }

        await interaction.deferUpdate();
        const target = await client.users.fetch(targetId).catch(() => null);
        if (!target) return;
        const view = selected === "staff" || selected === "history" ? selected : "profile";
        const card = await renderProfileView(client, guild, target, interaction.user, view);
        const menu = profileMenu(targetId, view, { isSelf, staff });
        await interaction.editReply({ embeds: [], files: [card], attachments: [], components: menu ? [menu] : [] });
    },
};
