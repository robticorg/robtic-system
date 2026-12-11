import {
    ActionRowBuilder,
    AttachmentBuilder,
    PermissionFlagsBits,
    StringSelectMenuBuilder,
    type Guild,
    type GuildMember,
    type User,
} from "discord.js";
import type { BotClient } from "@core/bot-client";
import { UserRepository } from "@database/repositories";
import { hasModerationAccess } from "@bot/utils/access";
import { L } from "@utils";
import { loadHistoryCard, loadProfileCard, loadStaffCard } from "./profile-data";
import { renderHistoryCard, renderProfileCard, renderStaffCard } from "./render-profile-card";

export type ProfileView = "profile" | "staff" | "history" | "settings";

/**
 * Staff on this server see a member's Staff view and History: whoever may read warnings here (/warnings — Moderate
 * Members, an allowed role on the dashboard, Administrators, the owner).
 */
export async function canSeeStaffViews(viewer: GuildMember | null): Promise<boolean> {
    return viewer ? hasModerationAccess(viewer, "warnings", PermissionFlagsBits.ModerateMembers) : false;
}

/**
 * The menu under the card: back to the profile, then Staff view and History for staff, and Settings on your own
 * profile. Nothing else: the card already shows the rest. No menu when there is nothing to switch to.
 */
export function profileMenu(targetId: string, current: ProfileView, opts: { isSelf: boolean; staff: boolean }): ActionRowBuilder<StringSelectMenuBuilder> | null {
    const options = [
        { label: L("Profile", "البروفايل"), description: L("The profile card", "بطاقة البروفايل"), value: "profile", emoji: "<:user:1578741538035339264>" },
        ...(opts.staff ? [
            { label: L("Staff view", "عرض الإدارة"), description: L("Roles and punishment level here", "الرولات ومستوى العقوبة هنا"), value: "staff", emoji: "<:shielduser:1578749050721796287>" },
            { label: L("History", "السجل"), description: L("Punishments and notes on this server", "العقوبات والملاحظات في هذا السيرفر"), value: "history", emoji: "<:document:1578748701407584460>" },
        ] : []),
        ...(opts.isSelf ? [{ label: L("Settings", "الإعدادات"), description: L("Display name and private profile", "الاسم المعروض وخصوصية البروفايل"), value: "settings", emoji: "<:setting:1578749030282821693>" }] : []),
    ];
    if (options.length < 2) return null;
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`profile_menu_${targetId}`)
            .setPlaceholder(L("More…", "المزيد…"))
            .addOptions(options.map(o => ({ ...o, default: o.value === current }))),
    );
}

/** The card for one view, ready to send or to replace the message's image with. */
export async function renderProfileView(
    client: BotClient,
    guild: Guild,
    target: User,
    viewer: User,
    view: Exclude<ProfileView, "settings">,
): Promise<AttachmentBuilder> {
    const member = guild.members.cache.get(target.id) ?? (await guild.members.fetch(target.id).catch(() => null));
    let png: Buffer;
    if (view === "staff") png = await renderStaffCard(await loadStaffCard(guild, target, member));
    else if (view === "history") png = await renderHistoryCard(await loadHistoryCard(client, guild, target));
    else {
        const isPrivate = target.id !== viewer.id && (await UserRepository.getPrivateProfile(target.id));
        png = await renderProfileCard(await loadProfileCard(client, guild, target, member), isPrivate);
    }
    return new AttachmentBuilder(png, { name: `profile-${view}.png` });
}
