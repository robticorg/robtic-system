import type { Guild, GuildMember, User } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { isBrandedGuild } from "@core/assets";
import { levelProgress } from "@core/xp";
import { getStreakSummary } from "@core/streak";
import { getUserHighestCombo } from "@core/combo";
import { getPointSummary } from "@core/points";
import { getProfileBadges } from "@core/profile";
import {
    ActivityRepository,
    ComboUserStatsRepository,
    NoteRepository,
    PeriodicStatRepository,
    PunishmentRepository,
    UserRepository,
    VoiceRepository,
} from "@database/repositories";
import type { IPunishment } from "@database/models";

// What the /profile cards show, read once per card. The cards themselves (render-profile-card.ts) only draw.

export const DEFAULT_ACCENT = "#5B8DEF";

export interface Level {
    level: number;
    progress: number;
    needed: number;
}

export interface RoleChip {
    name: string;
    /** `#rrggbb`, or null for a role with no colour. */
    color: string | null;
}

/** Who the card is about: shared by every card. */
export interface ProfileHead {
    displayName: string;
    username: string;
    avatarUrl: string;
    /** The member's profile colour (`#rrggbb`), or Robtic's blue. */
    accent: string;
}

export interface ProfileCard extends ProfileHead {
    bannerUrl: string | null;
    bio: string | null;
    accountCreated: Date;
    joinedServer: Date | null;
    /** The streak fire tier (`fire11-30`) when the member has a streak. */
    streakTier: string | null;
    streakDays: number;
    topCombo: boolean;
    topStreak: boolean;
    message: Level;
    voice: Level;
    voiceXpEarned: number;
    totalXp: number;
    rank: number;
    streakBest: number;
    combo: { value: string; sub: string };
    points: number;
    pointsRank: number;
    voiceSeconds: number;
    voiceWeekSeconds: number;
    roles: RoleChip[];
}

export interface StaffCard extends ProfileHead {
    roles: RoleChip[];
    punishmentLevel: number;
    levelName: string;
    activePunishments: number;
    totalRecords: number;
    notes: number;
}

export interface HistoryRecord {
    type: IPunishment["type"];
    reason: string;
    meta: string;
    status: "active" | "expired" | "removed" | "appealed";
}

export interface HistoryCard extends ProfileHead {
    punishmentLevel: number;
    records: HistoryRecord[];
    totalRecords: number;
    activeRecords: number;
    notes: { text: string; meta: string }[];
    totalNotes: number;
}

const COLOR = /^#[0-9a-f]{6}$/i;

const shortDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

async function head(target: User): Promise<ProfileHead> {
    const [displayName, customization] = await Promise.all([UserRepository.getDisplayName(target.id), UserRepository.getCustomization(target.id)]);
    return {
        displayName: displayName ?? target.globalName ?? target.username,
        username: target.username,
        avatarUrl: target.displayAvatarURL({ extension: "png", size: 256 }),
        accent: customization.profileColor && COLOR.test(customization.profileColor) ? customization.profileColor : DEFAULT_ACCENT,
    };
}

/** Roles highest first, without @everyone; `limit` keeps the top ones. */
export function memberRoles(member: GuildMember | null, limit = Infinity): RoleChip[] {
    if (!member) return [];
    return [...member.roles.cache.values()]
        .filter(r => r.id !== member.guild.id)
        .sort((a, b) => b.position - a.position)
        .slice(0, limit)
        .map(r => ({ name: r.name, color: r.color ? `#${r.color.toString(16).padStart(6, "0")}` : null }));
}

async function nameOf(client: BotClient, id: string): Promise<string> {
    const user = client.users.cache.get(id) ?? (await client.users.fetch(id).catch(() => null));
    return user ? `@${user.username}` : "unknown";
}

export async function loadProfileCard(client: BotClient, guild: Guild, target: User, member: GuildMember | null): Promise<ProfileCard> {
    const guildId = guild.id;
    const [base, customization, xp, rank, streak, combo, pointSummary, voiceStat, voiceWeek] = await Promise.all([
        head(target),
        UserRepository.getCustomization(target.id),
        ActivityRepository.findOrCreate(target.id, guildId, target.username),
        ActivityRepository.getRank(target.id, guildId),
        getStreakSummary(target.id, guildId, target.username),
        getUserHighestCombo(guildId, target.id),
        getPointSummary(guildId, target.id),
        VoiceRepository.getStat(guildId, target.id),
        PeriodicStatRepository.getValue(guildId, "weekly", "voiceTime", target.id),
    ]);
    const badges = await getProfileBadges(guildId, target.id, streak.record.currentStreak);

    let comboShown: ProfileCard["combo"];
    if (combo) {
        comboShown = { value: String(combo.pair.currentScore), sub: `Live with ${await nameOf(client, combo.partnerId)}` };
    } else {
        const stats = await ComboUserStatsRepository.get(guildId, target.id);
        comboShown = stats && stats.bestComboScore > 0 ? { value: String(stats.bestComboScore), sub: "Best ever" } : { value: "0", sub: "No combo yet" };
    }

    return {
        ...base,
        bannerUrl: customization.bannerUrl ?? null,
        bio: customization.bio ?? null,
        accountCreated: target.createdAt,
        joinedServer: member?.joinedAt ?? null,
        streakTier: badges.find(b => b.id.startsWith("fire"))?.id ?? null,
        streakDays: streak.record.currentStreak,
        topCombo: badges.some(b => b.id === "top-combo"),
        topStreak: badges.some(b => b.id === "top-streak"),
        message: levelProgress(xp.messageXP ?? 0),
        voice: levelProgress(xp.voiceXP ?? 0),
        voiceXpEarned: voiceStat?.totalXpEarned ?? 0,
        totalXp: xp.totalXP ?? 0,
        rank,
        streakBest: streak.record.bestStreak,
        combo: comboShown,
        points: pointSummary.points,
        pointsRank: pointSummary.rank,
        voiceSeconds: voiceStat?.totalActiveSeconds ?? 0,
        voiceWeekSeconds: voiceWeek ?? 0,
        roles: memberRoles(member),
    };
}

export async function loadStaffCard(guild: Guild, target: User, member: GuildMember | null): Promise<StaffCard> {
    const [base, level, records, notes] = await Promise.all([
        head(target),
        PunishmentRepository.getPunishmentLevel(guild.id, target.id),
        PunishmentRepository.findByUser(target.id, guild.id),
        NoteRepository.findByUser(guild.id, target.id, isBrandedGuild(guild.id)),
    ]);
    return {
        ...base,
        roles: memberRoles(member, 15),
        punishmentLevel: level,
        levelName: PunishmentRepository.getLevelInfo(level).name,
        activePunishments: records.filter(p => p.active && !p.appealed && !p.removedAt).length,
        totalRecords: records.length,
        notes: notes.length,
    };
}

function statusOf(p: IPunishment): HistoryRecord["status"] {
    if (p.removedAt) return "removed";
    if (p.appealed) return "appealed";
    return p.active ? "active" : "expired";
}

function durationText(ms: number | null): string | null {
    if (!ms || ms <= 0) return null;
    const hours = Math.round(ms / 3_600_000);
    if (hours < 1) return `${Math.max(1, Math.round(ms / 60_000))}m`;
    return hours % 24 === 0 && hours >= 48 ? `${hours / 24}d` : `${hours}h`;
}

/** This server's punishment records and notes for the member: only this server's, newest first. */
export async function loadHistoryCard(client: BotClient, guild: Guild, target: User): Promise<HistoryCard> {
    const [base, level, records, notes] = await Promise.all([
        head(target),
        PunishmentRepository.getPunishmentLevel(guild.id, target.id),
        PunishmentRepository.findByUser(target.id, guild.id),
        NoteRepository.findByUser(guild.id, target.id, isBrandedGuild(guild.id)),
    ]);
    const shownRecords = records.slice(0, 6);
    const shownNotes = notes.slice(0, 3);
    return {
        ...base,
        punishmentLevel: level,
        records: await Promise.all(shownRecords.map(async p => {
            const no = /(\d+)$/.exec(p.caseId ?? "")?.[1] ?? (p.warnNo ? String(p.warnNo) : null);
            const meta = [no ? `#${no}` : null, `by ${await nameOf(client, p.moderatorId)}`, shortDate(p.createdAt), durationText(p.duration)].filter(Boolean).join(" · ");
            return { type: p.type, reason: p.reason || "No reason", meta, status: statusOf(p) };
        })),
        totalRecords: records.length,
        activeRecords: records.filter(p => statusOf(p) === "active").length,
        notes: await Promise.all(shownNotes.map(async n => ({ text: n.content, meta: `by ${await nameOf(client, n.createdBy)} · ${shortDate(n.createdAt)}` }))),
        totalNotes: notes.length,
    };
}

export { shortDate };
