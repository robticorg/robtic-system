import { isBrandedGuild } from "@core/assets";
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
import { getStreakSummary } from "@core/streak";
import { getUserHighestCombo } from "@core/combo";
import { getPointSummary } from "@core/points";
import { VoiceRepository, PeriodicStatRepository } from "@database/repositories";
import { formatVoiceDuration } from "@bot/features/voice/utils/format-duration";
import { getProfileBadges } from "@core/profile";
import { BRANCH_EMOJIS as emoji } from "@config";
import { L } from "@utils";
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

    async run(interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const target = interaction.options.getUser("user") ?? interaction.user;
        const guildId = interaction.guildId!;
        const member = interaction.guild?.members.cache.get(target.id) ?? await interaction.guild?.members.fetch(target.id).catch(() => null);
        const currentUser = interaction.guild?.members.cache.get(interaction.user.id) ?? await interaction.guild?.members.fetch(interaction.user.id).catch(() => null);
        const isSelf = target.id === interaction.user.id;

        if(target !== interaction.user && member && await isStaff(member as GuildMember) && !(currentUser && await isStaff(currentUser as GuildMember))) return await interaction.editReply({ content: L("You can't view another staff member's profile.", "ما تقدر تشوف بروفايل إداري ثاني.") });

        const isPrivate = !isSelf && await UserRepository.getPrivateProfile(target.id);

        const punishmentLevel = !isPrivate ? await PunishmentRepository.getPunishmentLevel(guildId, target.id) : 0;
        const levelInfo = PunishmentRepository.getLevelInfo(punishmentLevel);
        const allPunishments = !isPrivate ? await PunishmentRepository.findByUser(target.id, guildId) : [];
        const activePunishments = allPunishments.filter(p => p.active && !p.appealed);
        const notes = !isPrivate ? await NoteRepository.findByUser(guildId, target.id, isBrandedGuild(guildId)) : [];

        const staffLevel = member && !isPrivate ? await getMemberLevel(member) : null;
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
        const levelLine = (label: (level: number) => string, p: ReturnType<typeof levelProgress>) =>
            `${label(p.level)}\n${buildXPBar(p.progress, p.needed)} \`${p.progress}/${p.needed}\` XP`;
        const rank = await ActivityRepository.getRank(target.id, guildId);

        const streak = await getStreakSummary(target.id, guildId, target.username);

        const activeCombo = await getUserHighestCombo(guildId, target.id);
        let comboValue: string;
        if (activeCombo) {
            comboValue = L(`🔥 **${activeCombo.pair.currentScore}** with <@${activeCombo.partnerId}>`, `🔥 **${activeCombo.pair.currentScore}** مع <@${activeCombo.partnerId}>`);
        } else {
            const comboStats = await ComboUserStatsRepository.get(guildId, target.id);
            comboValue = comboStats && comboStats.bestComboScore > 0
                ? L(`🏆 Best ever: **${comboStats.bestComboScore}**`, `🏆 أفضل رقم وصلته: **${comboStats.bestComboScore}**`)
                : L("No combo yet", "ماعندك كومبو لين الحين");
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
            .setTitle(`${emoji.user} ${L(`Profile — ${displayName}`, `البروفايل — ${displayName}`)}${badgeSuffix ? ` ${badgeSuffix}` : ""}`)
            .setThumbnail(target.displayAvatarURL({ size: 256 }))
            .setColor(embedColor)
            .addFields(
                { name: L("User", "اليوزر"), value: `<@${target.id}>`, inline: true },
                { name: L("Account Created", "تاريخ إنشاء الحساب"), value: `<t:${Math.floor(target.createdTimestamp / 1000)}:R>`, inline: true },
                ...(member ? [{ name: L("Joined Server", "تاريخ الانضمام للسيرفر"), value: member.joinedAt ? `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:R>` : L("Unknown", "غير معروف"), inline: true }] : []),
                ...(staffLevel && staffLevel.level !== "Member" ? [{ name: L("Staff Level", "رتبة الستاف"), value: `${staffLevel.level} (${staffLevel.score})`, inline: true }] : []),
                {
                    name: L("XP Levels", "مستويات الخبرة"),
                    value: `${levelLine(n => L(`💬 Message level **${n}**`, `💬 مستوى الرسائل **${n}**`), messageLevel)}\n${levelLine(n => L(`🎙️ Voice level **${n}**`, `🎙️ مستوى الصوت **${n}**`), voiceLevel)}`,
                    inline: true,
                },
                { name: L("Total XP", "إجمالي الخبرة"), value: `${xpRecord.totalXP} · #${rank}`, inline: true },
                { name: L("Streak", "الستريك"), value: L(`🔥 **${streak.record.currentStreak}** current — 🏆 **${streak.record.bestStreak}** best`, `🔥 **${streak.record.currentStreak}** حالي — 🏆 **${streak.record.bestStreak}** الأفضل`), inline: true },
                { name: L("Combo", "الكومبو"), value: comboValue, inline: true },
                { name: L("🎯 Points", "🎯 النقاط"), value: `${pointSummary.points}${pointSummary.rank > 0 ? ` (#${pointSummary.rank})` : ""}`, inline: true },
                {
                    name: "🎙️ Voice",
                    value: voiceStat
                        ? L(`${formatVoiceDuration(voiceStat.totalActiveSeconds)} active · ${formatVoiceDuration(voiceWeek)} this week · ${voiceStat.totalXpEarned} XP`, `${formatVoiceDuration(voiceStat.totalActiveSeconds)} نشاط · ${formatVoiceDuration(voiceWeek)} هذا الأسبوع · ${voiceStat.totalXpEarned} خبرة`)
                        : L("No voice activity yet", "ما في نشاط صوتي لين الحين"),
                    inline: true,
                },
                ...(!isPrivate ? [{ name: L("Roles", "الرولات"), value: roles }] : []),
            );

        if (customization.bio) {
            embed.setDescription(`> ${customization.bio}`);
        }
        if (customization.bannerUrl) {
            embed.setImage(customization.bannerUrl);
        }

        if (!isPrivate) {
            embed.addFields(
                { name: "​", value: `**${emoji.scan} ${L("Punishment Status", "حالة العقوبات")}**` },
                { name: L("Punishment Level", "مستوى العقوبة"), value: `${levelBar}\n\`${punishmentLevel}/100\` — **${levelInfo.name}**` },
                { name: L("Active Punishments", "العقوبات النشطة"), value: `${activePunishments.length}`, inline: true },
                { name: L("Total Records", "إجمالي السجلات"), value: `${allPunishments.length}`, inline: true },
                { name: L("Notes", "الملاحظات"), value: `${notes.length}`, inline: true },
            );
        }

        embed.setTimestamp();

        if (isPrivate) {
            embed.setFooter({ text: "<:padlock:1578748892571508776> This profile is private" });
        }

        const menuOptions = [
            { label: L("Activity", "النشاط"), description: L("View XP activity and recent logs", "شوف نشاط الخبرة وآخر السجلات"), value: "activity", emoji: emoji.status },
            { label: L("Streak", "الستريك"), description: L("View daily streak details", "شوف تفاصيل الستريك اليومي"), value: "streak", emoji: "🔥" },
            { label: L("Combo", "الكومبو"), description: L("View conversation combo details", "شوف تفاصيل كومبو المحادثة"), value: "combo", emoji: "<:message:1578748878294089808>" },
            { label: L("Notes", "الملاحظات"), description: L("View all notes for this user", "شوف كل الملاحظات على هذا اليوزر"), value: "notes", emoji: emoji.info },
            { label: L("Punishment History", "سجل العقوبات"), description: L("View full punishment history", "شوف كامل سجل العقوبات"), value: "history", emoji: emoji.note },
            ...(isSelf ? [{ label: L("Settings", "الإعدادات"), description: L("Change your language and display name", "غيّر اسمك المعروض وخصوصية بروفايلك"), value: "settings", emoji: "<:setting:1578749030282821693>" }] : []),
        ];

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`profile_menu_${target.id}`)
            .setPlaceholder(L("View more details...", "شوف تفاصيل أكثر..."))
            .addOptions(menuOptions)
            .setDisabled(!isSelf);

        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);

        await interaction.editReply({ embeds: [embed], components: [row] });
    },
};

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
