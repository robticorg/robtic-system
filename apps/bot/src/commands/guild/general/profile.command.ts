import {
    SlashCommandBuilder,
    ChatInputCommandInteraction,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    MessageFlags,
    type GuildMember,
} from "discord.js";
import { COLORS } from "@constants";
import { PunishmentRepository, NoteRepository, ActivityRepository, ComboUserStatsRepository, UserRepository } from "@database/repositories";
import { getMemberLevel, isStaff } from "@bot/utils/access";
import { levelProgress } from "@core/xp";
import { getStaffActivity, getSupportStats } from "@bot/utils/staff-activity";
import { getStreakSummary } from "@core/streak";
import { getUserHighestCombo } from "@core/combo";
import { getPointSummary } from "@core/points";
import { VoiceRepository, PeriodicStatRepository } from "@database/repositories";
import { formatVoiceDuration } from "@bot/features/voice/utils/format-duration";
import { getProfileBadges } from "@core/profile";
import { getUserLang, t } from "@bot/utils/lang";
import { BRANCH_EMOJIS as emoji } from "@config";
import { hasGuildBotAdmin, isGuildOperator } from "@bot/utils/access";
import { buildBotProfileModal } from "@bot/utils/bot-profile/bot-profile-form";

import { L } from "@utils";
export default {
    scope: "guild",
    access: "general",
    category: "Profile",
    data: new SlashCommandBuilder()
        .setName("profile")
        .setDescription("View a user's profile, or set the bot's profile in this server")
        .addSubcommand(sub => sub
            .setName("view")
            .setDescription("View a user's profile and information")
            .addUserOption(opt =>
                opt.setName("user").setDescription("The user to view (defaults to yourself)").setRequired(false)
            ))
        .addSubcommand(sub => sub
            .setName("config")
            .setDescription("Set the bot's logo, banner, nickname and bio in this server (admins)")),

    // `!profile` and `!profile @user` keep working as `view`; `config` opens a form, slash only.
    prefixDefaultSubcommand: "view",
    modalOnlySubcommands: ["config"],

    async run(interaction: ChatInputCommandInteraction) {
        if (interaction.options.getSubcommand() === "config") return runConfig(interaction);

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const target = interaction.options.getUser("user") ?? interaction.user;
        const guildId = interaction.guildId!;
        const member = interaction.guild?.members.cache.get(target.id) ?? await interaction.guild?.members.fetch(target.id).catch(() => null);
        const currentUser = interaction.guild?.members.cache.get(interaction.user.id) ?? await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
        const isSelf = target.id === interaction.user.id;

        if(target !== interaction.user && member && await isStaff(member as GuildMember) && !(currentUser && await isStaff(currentUser as GuildMember))) return await interaction.editReply({ content: L("You can't view another staff member's profile.", "ما تقدر تشوف بروفايل إداري ثاني.") });

        const lang = await getUserLang(currentUser as GuildMember | null);

        const isPrivate = !isSelf && await UserRepository.getPrivateProfile(target.id);

        const punishmentLevel = !isPrivate ? await PunishmentRepository.getPunishmentLevel(guildId, target.id) : 0;
        const levelInfo = PunishmentRepository.getLevelInfo(punishmentLevel);
        const allPunishments = !isPrivate ? await PunishmentRepository.findByUser(target.id, guildId) : [];
        const activePunishments = allPunishments.filter(p => p.active && !p.appealed);
        const notes = !isPrivate ? await NoteRepository.findByUser(target.id) : [];

        const staffLevel = member && !isPrivate ? await getMemberLevel(member) : null;
        const memberIsStaff = member && !isPrivate ? await isStaff(member) : false;
        const roles = member?.roles.cache
            .filter(r => r.id !== guildId)
            .sort((a, b) => b.position - a.position)
            .map(r => `<@&${r.id}>`)
            .slice(0, 15)
            .join(", ") || "None";

        const levelBar = buildLevelBar(punishmentLevel);

        const xpRecord = await ActivityRepository.findOrCreate(target.id, guildId, target.username);
        const messageLevel = levelProgress(xpRecord.messageXP ?? 0);
        const voiceLevel = levelProgress(xpRecord.voiceXP ?? 0);
        const levelLine = (key: string, p: ReturnType<typeof levelProgress>) =>
            `${t(key, lang, { level: `${p.level}` })}\n${buildXPBar(p.progress, p.needed)} \`${p.progress}/${p.needed}\` XP`;
        const rank = await ActivityRepository.getRank(target.id, guildId);

        const streak = await getStreakSummary(target.id, guildId, target.username);

        const activeCombo = await getUserHighestCombo(guildId, target.id);
        let comboValue: string;
        if (activeCombo) {
            comboValue = t("profile.combo_active_value", lang, { score: `${activeCombo.pair.currentScore}`, partnerId: activeCombo.partnerId });
        } else {
            const comboStats = await ComboUserStatsRepository.get(guildId, target.id);
            comboValue = comboStats && comboStats.bestComboScore > 0
                ? t("profile.combo_best_value", lang, { score: `${comboStats.bestComboScore}` })
                : t("profile.combo_none_value", lang);
        }

        const displayName = await UserRepository.getDisplayName(target.id) ?? target.username;
        const customization = await UserRepository.getCustomization(target.id);

        const [pointSummary, voiceStat, voiceWeek] = await Promise.all([
            getPointSummary(guildId, target.id),
            VoiceRepository.getStat(guildId, target.id),
            PeriodicStatRepository.getValue(guildId, "weekly", "voiceTime", target.id),
        ]);

        const profileColor = customization.profileColor && /^#[0-9a-f]{6}$/i.test(customization.profileColor)
            ? Number.parseInt(customization.profileColor.slice(1), 16)
            : null;
        const embedColor = !isPrivate && punishmentLevel >= 60 ? COLORS.moderation
            : !isPrivate && punishmentLevel >= 20 ? COLORS.warning
            : profileColor ?? COLORS.info;

        const badges = await getProfileBadges(guildId, target.id, streak.record.currentStreak);
        const badgeSuffix = [
            badges.some(b => b.id === "top-combo") ? "👑<:message:1578748878294089808>" : "",
            badges.some(b => b.id === "top-streak") ? "👑🔥" : "",
        ].filter(Boolean).join(" ");

        const embed = new EmbedBuilder()
            .setTitle(`${emoji.user} ${t("profile.title", lang, { username: displayName })}${badgeSuffix ? ` ${badgeSuffix}` : ""}`)
            .setThumbnail(target.displayAvatarURL({ size: 256 }))
            .setColor(embedColor)
            .addFields(
                { name: t("profile.field_user", lang), value: `<@${target.id}>`, inline: true },
                { name: t("profile.field_account_created", lang), value: `<t:${Math.floor(target.createdTimestamp / 1000)}:R>`, inline: true },
                ...(member ? [{ name: t("profile.field_joined_server", lang), value: member.joinedAt ? `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:R>` : L("Unknown", "غير معروف"), inline: true }] : []),
                ...(staffLevel && staffLevel.level !== "Member" ? [{ name: t("profile.field_staff_level", lang), value: `${staffLevel.level} (${staffLevel.score})`, inline: true }] : []),
                {
                    name: t("profile.field_xp_level", lang),
                    value: `${levelLine("profile.message_level_value", messageLevel)}\n${levelLine("profile.voice_level_value", voiceLevel)}`,
                    inline: true,
                },
                { name: t("profile.field_total_xp", lang), value: `${xpRecord.totalXP} · #${rank}`, inline: true },
                { name: t("profile.field_streak", lang), value: t("profile.streak_value", lang, { current: `${streak.record.currentStreak}`, best: `${streak.record.bestStreak}` }), inline: true },
                { name: t("profile.field_combo", lang), value: comboValue, inline: true },
                { name: L("🎯 Points", "🎯 النقاط"), value: `${pointSummary.points}${pointSummary.rank > 0 ? ` (#${pointSummary.rank})` : ""}`, inline: true },
                {
                    name: "🎙️ Voice",
                    value: voiceStat
                        ? L(`${formatVoiceDuration(voiceStat.totalActiveSeconds)} active · ${formatVoiceDuration(voiceWeek)} this week · ${voiceStat.totalXpEarned} XP`, `${formatVoiceDuration(voiceStat.totalActiveSeconds)} نشاط · ${formatVoiceDuration(voiceWeek)} هذا الأسبوع · ${voiceStat.totalXpEarned} خبرة`)
                        : L("No voice activity yet", "ما في نشاط صوتي لين الحين"),
                    inline: true,
                },
                ...(!isPrivate ? [{ name: t("profile.field_roles", lang), value: roles }] : []),
            );

        if (customization.bio) {
            embed.setDescription(`> ${customization.bio}`);
        }
        if (customization.bannerUrl) {
            embed.setImage(customization.bannerUrl);
        }

        if (memberIsStaff) {
            const staffData = await getStaffActivity(target.id, guildId);
            const supportStats = await getSupportStats(target.id);

            embed.addFields(
                { name: "​", value: `**${emoji.gear} ${t("profile.staff_section", lang)}**` },
                { name: t("profile.field_support_points", lang), value: `${staffData.supportPoints}`, inline: true },
                { name: t("profile.field_penalties", lang), value: `${staffData.penalties}`, inline: true },
                { name: t("profile.field_sessions_resolved", lang), value: `${supportStats.totalResolved}/${supportStats.totalClaimed}`, inline: true },
            );
        }

        if (!isPrivate) {
            embed.addFields(
                { name: "​", value: `**${emoji.scan} ${t("profile.punishment_section", lang)}**` },
                { name: t("profile.field_punishment_level", lang), value: `${levelBar}\n\`${punishmentLevel}/100\` — **${levelInfo.name}**` },
                { name: t("profile.field_active_punishments", lang), value: `${activePunishments.length}`, inline: true },
                { name: t("profile.field_total_records", lang), value: `${allPunishments.length}`, inline: true },
                { name: t("profile.field_notes", lang), value: `${notes.length}`, inline: true },
            );
        }

        embed.setTimestamp();

        if (isPrivate) {
            embed.setFooter({ text: "<:padlock:1578748892571508776> This profile is private" });
        }

        const menuOptions = [
            { label: t("profile.menu_activity", lang), description: t("profile.menu_activity_desc", lang), value: "activity", emoji: emoji.status },
            { label: t("profile.menu_streak", lang), description: t("profile.menu_streak_desc", lang), value: "streak", emoji: "🔥" },
            { label: t("profile.menu_combo", lang), description: t("profile.menu_combo_desc", lang), value: "combo", emoji: "<:message:1578748878294089808>" },
            ...(memberIsStaff ? [{ label: t("profile.menu_staff_activity", lang), description: t("profile.menu_staff_activity_desc", lang), value: "staff_activity", emoji: emoji.trophy }] : []),
            { label: t("profile.menu_notes", lang), description: t("profile.menu_notes_desc", lang), value: "notes", emoji: emoji.info },
            { label: t("profile.menu_history", lang), description: t("profile.menu_history_desc", lang), value: "history", emoji: emoji.note },
            ...(isSelf ? [{ label: t("profile.menu_settings", lang), description: t("profile.menu_settings_desc", lang), value: "settings", emoji: "<:setting:1578749030282821693>" }] : []),
        ];

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`profile_menu_${target.id}`)
            .setPlaceholder(t("profile.menu_placeholder", lang))
            .addOptions(menuOptions)
            .setDisabled(!isSelf);

        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);

        await interaction.editReply({ embeds: [embed], components: [row] });
    },
};

async function runConfig(interaction: ChatInputCommandInteraction) {
    const member = interaction.member as GuildMember | null;
    if (!interaction.guild || !member || !(isGuildOperator(member) || await hasGuildBotAdmin(member))) {
        await interaction.reply({ content: L("<:close:1578748691442049164> Only server admins can change the bot's profile.", "<:close:1578748691442049164> تغيير بروفايل البوت للإدارة فقط."), flags: MessageFlags.Ephemeral });
        return;
    }
    const me = interaction.guild.members.me ?? await interaction.guild.members.fetchMe();
    await interaction.showModal(buildBotProfileModal(me.nickname));
}

function buildLevelBar(level: number): string {
    const total = 20;
    const filled = Math.round((level / 100) * total);
    const empty = total - filled;
    const filledChar = level >= 80 ? "🟥" : level >= 60 ? "🟧" : level >= 40 ? "🟨" : level >= 20 ? "🟩" : "⬜";
    return filledChar.repeat(filled) + "⬛".repeat(empty);
}

function buildXPBar(current: number, max: number): string {
    const total = 10;
    const filled = max > 0 ? Math.round((current / max) * total) : 0;
    return "█".repeat(filled) + "░".repeat(total - filled);
}
