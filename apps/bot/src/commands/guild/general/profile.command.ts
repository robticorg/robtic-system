import { SlashCommandBuilder, ChatInputCommandInteraction, MessageFlags, type GuildMember } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { isSeniorModerator } from "@bot/utils/access";
import { canSeeStaffViews, profileMenu, renderProfileView } from "@bot/utils/profile/profile-view";
import { L } from "@utils";

/**
 * /profile: the member's card (images/profile, drawn by utils/profile). Someone else's private profile shows the
 * private card. The menu under it holds only Settings (your own profile) and, for staff, Staff view and History.
 */
export default {
    scope: "guild",
    access: "general",
    category: "Profile",
    data: new SlashCommandBuilder()
        .setName("profile")
        .setDescription("A member's profile: levels, voice, points, streaks and more")
        .addUserOption(opt =>
            opt.setName("user").setDescription("The user to view (defaults to yourself)").setRequired(false)
        ),

    async run(interaction: ChatInputCommandInteraction, client: BotClient) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const guild = interaction.guild!;
        const target = interaction.options.getUser("user") ?? interaction.user;
        const isSelf = target.id === interaction.user.id;
        const member = guild.members.cache.get(target.id) ?? await guild.members.fetch(target.id).catch(() => null);
        const viewer = guild.members.cache.get(interaction.user.id) ?? await guild.members.fetch(interaction.user.id).catch(() => null);

        if (!isSelf && member && await isSeniorModerator(member as GuildMember) && !(viewer && await isSeniorModerator(viewer as GuildMember))) {
            await interaction.editReply({ content: L("You can't view another staff member's profile.", "ما تقدر تشوف بروفايل إداري ثاني.") });
            return;
        }

        const card = await renderProfileView(client, guild, target, interaction.user, "profile");
        const menu = profileMenu(target.id, "profile", { isSelf, staff: await canSeeStaffViews(viewer as GuildMember | null) });
        await interaction.editReply({ files: [card], components: menu ? [menu] : [] });
    },
};
