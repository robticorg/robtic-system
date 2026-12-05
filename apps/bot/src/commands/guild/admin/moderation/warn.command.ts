import {
    SlashCommandBuilder,
    ChatInputCommandInteraction,
    AutocompleteInteraction,
    EmbedBuilder,
    MessageFlags,
    type GuildMember,
} from "discord.js";
import type { BotClient } from "@core/bot-client";
import { COLORS, MEMBER_PUNISHMENTS } from "@constants";
import { PunishConfigRepository, PunishmentRepository, ReasonRepository } from "@database/repositories";
import { cleanWarnSteps, parseWarnNo, stepAt, warnChoice } from "@constants/warnings";
import { runWarnStep } from "@bot/utils/moderation/warn-steps";
import { L, errorText } from "@utils";
import { getUserLang, t } from "@bot/utils/lang";
import { canActOn } from "@bot/utils/moderation/hierarchy";
import { needsProof, buildProofModal, openProofRequest, sendShortcutProofDM, awardPunishPoints } from "@bot/utils/moderation/punish-flow";

/** Swaps the member's punishment-step role for the one their level now reaches. */
async function applyLevelRole(member: GuildMember, roleId: string | null): Promise<void> {
    const ladder = new Set<string>(Object.values(MEMBER_PUNISHMENTS).map(p => p.id));
    for (const [, role] of member.roles.cache.filter(r => ladder.has(r.id))) await member.roles.remove(role).catch(() => null);
    if (roleId) await member.roles.add(roleId).catch(() => null);
}

/**
 * Why a moderator may not punish this member, or null when they may: not themselves, not a bot, not someone at or
 * above their own highest role. Shared by warn, mute and jail.
 */
export function punishBlocker(moderator: GuildMember | null, target: GuildMember | null, targetIsBot: boolean): string | null {
    if (targetIsBot) return L("Bots can't be punished.", "ما ينعاقب بوت.");
    if (!moderator || !target) return null;
    if (moderator.id === target.id) return L("You can't punish yourself.", "ما تقدر تعاقب نفسك.");
    if (!canActOn(moderator, target)) return L("You can't punish someone whose highest role is at or above your own.", "ما تقدر تعاقب شخص رتبته أعلى من رتبتك أو تساويها.");
    return null;
}

/**
 * Gives a warning: the server's next warning number, the case, the punishment level and its role, a DM, then the
 * server's automatic action if this warning reaches one of its counts. Used by /warn add, the context menu and the
 * proof flow.
 */
export async function executeWarn(
    client: BotClient,
    guildId: string,
    targetId: string,
    targetUsername: string,
    reason: string,
    moderatorId: string,
    member: GuildMember | null | undefined,
) {
    const warnNo = await PunishmentRepository.nextWarnNo(guildId);
    const { caseId } = await PunishmentRepository.createCase({
        guildId,
        userId: targetId,
        moderatorId,
        type: "warn",
        reason,
        active: true,
        warnNo,
    });

    const newLevel = await PunishmentRepository.getPunishmentLevel(guildId, targetId);
    const levelInfo = PunishmentRepository.getLevelInfo(newLevel);

    if (member) {
        await applyLevelRole(member, levelInfo.roleId);
        if (newLevel >= MEMBER_PUNISHMENTS.tempMute.level && newLevel < MEMBER_PUNISHMENTS.tempBan.level) {
            await member.timeout(24 * 60 * 60 * 1000, `Auto-mute: punishment level ${newLevel}`).catch(() => null);
        }
        if (newLevel >= MEMBER_PUNISHMENTS.permBan.level) {
            await member.roles.add(MEMBER_PUNISHMENTS.permBan.id).catch(() => null);
        }
    }

    const user = await client.users.fetch(targetId).catch(() => null);
    if (user) {
        const lang = await getUserLang(member);
        const dmEmbed = new EmbedBuilder()
            .setTitle(t("moderation.warn_title", lang))
            .setColor(COLORS.warning)
            .setDescription(t("moderation.warn_desc", lang, { reason: reason }))
            .setFooter({ text: `#${warnNo}` })
            .setTimestamp();
        await user.send({ embeds: [dmEmbed] }).catch(() => null);
    }

    // The server's automatic action at this many active warnings, if it has one.
    const count = (await PunishmentRepository.activeWarns(guildId, targetId)).length;
    const config = await PunishConfigRepository.getCached(guildId).catch(() => null);
    const step = stepAt(count, cleanWarnSteps(config?.warnSteps));
    const stepText = step ? await runWarnStep(client, guildId, targetId, targetUsername, member, step, count) : null;

    const embed = new EmbedBuilder()
        .setTitle(L(`<:warning:1578749104303902810> Warning #${warnNo}`, `<:warning:1578749104303902810> تحذير #${warnNo}`))
        .setColor(COLORS.warning)
        .addFields(
            { name: L("Member", "العضو"), value: `<@${targetId}>`, inline: true },
            { name: L("Moderator", "المشرف"), value: `<@${moderatorId}>`, inline: true },
            { name: L("Warnings", "التحذيرات"), value: L(`${count} active`, `${count} فعّال`), inline: true },
            { name: L("Reason", "السبب"), value: reason },
            { name: L("Punishment level", "مستوى العقوبة"), value: `\`${newLevel}/100\` — ${levelInfo.name}`, inline: true },
            { name: L("Case", "الحالة"), value: `\`${caseId}\``, inline: true },
            ...(stepText ? [{ name: L("Automatic action", "إجراء تلقائي"), value: stepText }] : []),
        )
        .setTimestamp();

    const moderator = await client.users.fetch(moderatorId).catch(() => null);
    await awardPunishPoints(guildId, moderatorId, moderator?.username ?? moderatorId, "warn");

    return { embed, caseId, warnNo, newLevel, levelInfo };
}

export default {
    scope: "guild",
    category: "Moderation",
    data: new SlashCommandBuilder()
        .setName("warn")
        .setDescription("Give or remove a warning")
        .addSubcommand(sub =>
            sub.setName("add")
                .setDescription("Warn a member")
                .addUserOption(opt => opt.setName("target").setDescription("The member to warn").setRequired(true))
                .addStringOption(opt => opt.setName("reason").setDescription("Pick a reason or write one").setRequired(true).setAutocomplete(true).setMaxLength(400))
        )
        .addSubcommand(sub =>
            sub.setName("remove")
                .setDescription("Remove one of a member's warnings")
                .addUserOption(opt => opt.setName("target").setDescription("The member").setRequired(true))
                .addStringOption(opt => opt.setName("warning").setDescription("Which warning (its number)").setRequired(true).setAutocomplete(true))
                .addStringOption(opt => opt.setName("reason").setDescription("Why it's removed (optional)").setRequired(false).setMaxLength(400))
        ),

    requiredPermission: 20,

    async run(interaction: ChatInputCommandInteraction, client: BotClient) {
        const guild = interaction.guild;
        const refuse = (content: string) => interaction.reply({ content: errorText(content), flags: MessageFlags.Ephemeral });
        if (!guild) return void await refuse(L("This command can only be used in a server.", "هذا الأمر يعمل داخل السيرفر فقط."));

        const sub = interaction.options.getSubcommand();
        const target = interaction.options.getUser("target", true);
        const guildId = guild.id;
        const member = guild.members.cache.get(target.id) ?? await guild.members.fetch(target.id).catch(() => null);

        if (sub === "add") {
            const reasonKey = interaction.options.getString("reason", true);
            const modMember = interaction.member as GuildMember;

            const blocked = punishBlocker(modMember, member, target.bot);
            if (blocked) return void await refuse(blocked);

            if (await needsProof(modMember)) {
                if ((interaction as { isPrefix?: boolean }).isPrefix) {
                    const sent = await sendShortcutProofDM(client, interaction.user.id, "warn", guildId, target.id, reasonKey);
                    await interaction.reply({
                        content: sent
                            ? L("<:message:1578748878294089808> Check your DMs: send the proof there to finish this warning.", "<:message:1578748878294089808> شيك على الخاص: أرسل الدليل هناك عشان يكتمل التحذير.")
                            : errorText(L("I couldn't DM you for the proof (check your privacy settings). Ask a Manager+ to run it instead.", "ما قدرت أراسلك بالخاص للدليل (شيك إعدادات الخصوصية). اطلب من Manager+ ينفذه.")),
                    });
                    return;
                }
                await interaction.showModal(buildProofModal(await openProofRequest({ guildId, type: "warn", targetId: target.id, reasonKey, moderatorId: interaction.user.id }), "warn"));
                return;
            }

            await interaction.deferReply();
            const reasonDoc = await ReasonRepository.findByKey(reasonKey, guildId);
            const reason = reasonDoc?.label ?? reasonKey;

            const result = await executeWarn(client, guildId, target.id, target.username, reason, interaction.user.id, member);
            await interaction.editReply({ embeds: [result.embed] });
            return;
        }

        if (sub === "remove") {
            const warnNo = parseWarnNo(interaction.options.getString("warning", true));
            if (!warnNo) return void await refuse(L("Pick a warning from the list, or write its number (like 12).", "اختر تحذير من القائمة، أو اكتب رقمه (مثل 12)."));
            const warning = await PunishmentRepository.findWarn(guildId, warnNo);
            if (!warning || warning.userId !== target.id) return void await refuse(L(`Warning #${warnNo} isn't one of <@${target.id}>'s.`, `التحذير #${warnNo} مو من تحذيرات <@${target.id}>.`));
            if (warning.appealed) return void await refuse(L(`Warning #${warnNo} was already removed.`, `التحذير #${warnNo} انشال من قبل.`));

            await interaction.deferReply();
            const why = interaction.options.getString("reason")?.trim() || null;
            await PunishmentRepository.removeWarn(guildId, warnNo, interaction.user.id, why);
            const newLevel = await PunishmentRepository.getPunishmentLevel(guildId, target.id);
            const levelInfo = PunishmentRepository.getLevelInfo(newLevel);
            if (member) await applyLevelRole(member, levelInfo.roleId);
            const left = (await PunishmentRepository.activeWarns(guildId, target.id)).length;

            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setTitle(L(`<:success:1578749069147504650> Warning #${warnNo} removed`, `<:success:1578749069147504650> انشال التحذير #${warnNo}`))
                        .setColor(COLORS.success)
                        .addFields(
                            { name: L("Member", "العضو"), value: `<@${target.id}>`, inline: true },
                            { name: L("Warnings left", "التحذيرات الباقية"), value: String(left), inline: true },
                            { name: L("Was for", "كان بسبب"), value: warning.reason },
                            ...(why ? [{ name: L("Removed because", "سبب الإزالة"), value: why }] : []),
                            { name: L("Punishment level", "مستوى العقوبة"), value: `\`${newLevel}/100\` — ${levelInfo.name}`, inline: true },
                        )
                        .setTimestamp(),
                ],
                allowedMentions: { parse: [] },
            });
        }
    },

    async autocomplete(interaction: AutocompleteInteraction, _client: BotClient) {
        const focused = interaction.options.getFocused(true);
        const sub = interaction.options.getSubcommand();
        const query = focused.value.toLowerCase().replace(/^#/, "");

        if (focused.name === "reason" && sub === "add") {
            const reasons = await ReasonRepository.findByType("warn", interaction.guildId!);
            const filtered = reasons
                .filter(r => r.key.includes(query) || r.label.toLowerCase().includes(query))
                .slice(0, 25);
            await interaction.respond(filtered.map(r => ({ name: r.label.slice(0, 100), value: r.key })));
            return;
        }

        // The chosen member's warnings that still count: "#12 · Spam in #general · 3 d ago".
        if (focused.name === "warning" && sub === "remove") {
            const targetId = interaction.options.get("target")?.value as string | undefined;
            if (!targetId) return void await interaction.respond([]);
            const warns = await PunishmentRepository.activeWarns(interaction.guildId!, targetId);
            const filtered = warns
                .filter(w => w.warnNo !== null)
                .filter(w => !query || String(w.warnNo).startsWith(query) || w.reason.toLowerCase().includes(query))
                .slice(0, 25);
            await interaction.respond(filtered.map(w => warnChoice({ warnNo: w.warnNo!, reason: w.reason, createdAt: w.createdAt })));
        }
    },
};
