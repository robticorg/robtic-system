import { L } from "@utils/lang-context";
import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { MODERATION_ACTION_MESSAGES as MSG } from "@constants";
import { openRolesSession, renderRolesPanel } from "@bot/utils/roles-view/roles-panel";

/**
 * `roles` — every role on the server, 10 per page, in Wolf Manager's layout: name, ID, mention,
 * members, and the staff type and level (from the staff API, `/internal/staff/role`) for staff
 * roles. < > to page, search by name or id, filter (type, staff level range, minimum members, sort).
 */
export default {
    scope: "guild",
    access: "general",
    category: "Moderation",
    data: new SlashCommandBuilder()
        .setName("roles")
        .setDescription("Every role on this server: type, staff order and members — search and filter"),

    async run(interaction: ChatInputCommandInteraction) {
        const guild = interaction.guild;
        if (!guild) {
            await interaction.reply({ content: MSG.guildOnly });
            return;
        }

        await interaction.deferReply();

        const session = await openRolesSession(guild, interaction.user.id);
        if (!session.rows.length) {
            await interaction.editReply({ content: L("This server has no roles to show.", "ما في رولات تنعرض بهذا السيرفر.") });
            return;
        }

        await interaction.editReply(renderRolesPanel(session));
    },
};
