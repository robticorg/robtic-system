import { ButtonInteraction, EmbedBuilder, MessageFlags, type GuildMember } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { COLORS } from "@constants";
import { PunishRequestRepository } from "@database/repositories";
import { L, errorText } from "@utils";
import { isSeniorModerator } from "@bot/utils/access";
import { canActOn } from "@bot/utils/moderation/hierarchy";
import { applyPunishment, type PunishmentToApply } from "@bot/utils/moderation/punish-flow/apply-request";


/** Senior moderators (operators and bot-admin roles) decide, and only on members ranked below them. A request is claimed atomically, so two clicks can't punish twice. */
export default {
    /** Approve / Deny on a junior moderator's request: `punish_req:<id>:approve|deny`. */
    customId: /^punish_req:([a-f0-9]{24}):(approve|deny)$/,

    async run(interaction: ButtonInteraction, client: BotClient) {
        const guild = interaction.guild;
        if (!guild) return;

        const approver = interaction.member as GuildMember;
        if (!(await isSeniorModerator(approver))) {
            await interaction.reply({ content: errorText(L("Only admins and bot-admin roles can approve or deny requests.", "الموافقة أو الرفض للأدمن ورتب إدارة البوت فقط.")), flags: MessageFlags.Ephemeral });
            return;
        }

        const [, requestId, action] = interaction.customId.split(":") as [string, string, "approve" | "deny"];
        if (action === "approve") {
            const pending = await PunishRequestRepository.get(requestId);
            const target = pending && (guild.members.cache.get(pending.targetId) ?? await guild.members.fetch(pending.targetId).catch(() => null));
            if (target && !canActOn(approver, target)) {
                await interaction.reply({ content: errorText(L("You can't approve a punishment on someone whose highest role is at or above your own.", "ما تقدر توافق على عقوبة شخص رتبته أعلى من رتبتك أو تساويها.")), flags: MessageFlags.Ephemeral });
                return;
            }
        }
        const claimed = await PunishRequestRepository.claim(requestId, "pending", action === "approve" ? "approved" : "denied", interaction.user.id);
        if (!claimed || claimed.guildId !== guild.id) {
            await interaction.reply({ content: errorText(L("This request was already handled.", "هذا الطلب تم التعامل معه من قبل.")), flags: MessageFlags.Ephemeral });
            return;
        }
        const request: PunishmentToApply = { type: claimed.type, targetId: claimed.targetId, reasonKey: claimed.reasonKey, moderatorId: claimed.moderatorId, extra: claimed.extra };

        await interaction.deferUpdate();

        if (action === "deny") {
            const denied = new EmbedBuilder()
                .setTitle(L("<:close:1578748691442049164> Request denied", "<:close:1578748691442049164> تم رفض الطلب"))
                .setColor(COLORS.error)
                .setDescription(L(
                    `<@${interaction.user.id}> denied <@${request.moderatorId}>'s ${request.type} request against <@${request.targetId}>.`,
                    `<@${interaction.user.id}> رفض طلب ${request.type} من <@${request.moderatorId}> على <@${request.targetId}>.`,
                ))
                .setTimestamp();
            await interaction.editReply({ embeds: [denied], components: [] });
            return;
        }

        const embed = await applyPunishment(client, guild, request);
        embed.setFooter({ text: L(`Approved by ${interaction.user.username}`, `وافق عليه ${interaction.user.username}`) });
        await interaction.editReply({ embeds: [embed], components: [] });
    },
};
