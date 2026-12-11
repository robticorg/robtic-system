import { SlashCommandBuilder, ChatInputCommandInteraction, EmbedBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { COLORS } from "@constants";
import { PunishmentRepository } from "@database/repositories";
import { L, errorText } from "@utils";

/** /warnings user (or !warnings @user): the member's warnings that still count, newest first, with their numbers. */
export default {
    scope: "guild",
    category: "Moderation",
    data: new SlashCommandBuilder()
        .setName("warnings")
        .setDescription("See a member's warnings")
        .addUserOption(opt => opt.setName("target").setDescription("The member").setRequired(true)),

    permission: PermissionFlagsBits.ModerateMembers,

    async run(interaction: ChatInputCommandInteraction, _client: BotClient) {
        const guild = interaction.guild;
        if (!guild) return void await interaction.reply({ content: errorText(L("This command can only be used in a server.", "هذا الأمر يعمل داخل السيرفر فقط.")), flags: MessageFlags.Ephemeral });
        const target = interaction.options.getUser("target", true);

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const warns = await PunishmentRepository.activeWarns(guild.id, target.id);
        const level = await PunishmentRepository.getPunishmentLevel(guild.id, target.id);
        const levelInfo = PunishmentRepository.getLevelInfo(level);

        if (!warns.length) {
            await interaction.editReply({ content: L(`<@${target.id}> has no warnings.`, `<@${target.id}> ما عنده تحذيرات.`), allowedMentions: { parse: [] } });
            return;
        }

        const shown = warns.slice(0, 15);
        const lines = shown.map((w) => `**#${w.warnNo}** · ${w.reason}\n> ${L("by", "بواسطة")} <@${w.moderatorId}> · <t:${Math.floor(w.createdAt.getTime() / 1000)}:R>`);
        if (warns.length > shown.length) lines.push(L(`…and ${warns.length - shown.length} older.`, `…و ${warns.length - shown.length} أقدم.`));

        await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setTitle(L(`<:warning:1578749104303902810> Warnings: ${target.username}`, `<:warning:1578749104303902810> تحذيرات: ${target.username}`))
                    .setDescription(lines.join("\n\n"))
                    .setColor(COLORS.warning)
                    .setFooter({ text: L(`${warns.length} warning(s) · Punishment level ${level}/100 (${levelInfo.name}) · /warn remove to take one off`, `${warns.length} تحذير · مستوى العقوبة ${level}/100 (${levelInfo.name}) · ‎/warn remove لإزالة واحد`) })
                    .setTimestamp(),
            ],
            allowedMentions: { parse: [] },
        });
    },
};
