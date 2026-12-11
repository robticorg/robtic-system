import { L } from "@utils/lang-context";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ContainerBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    escapeMarkdown,
    type Guild,
} from "discord.js";
import { randomBytes } from "node:crypto";
import { TOP_DEFAULT_ACCENT } from "@constants";
import { buttonEmoji, emoji } from "@config";
import { getStaffRoles } from "@core/staff-api";
import { ServerConfigRepository } from "@database/repositories";
import {
    ROLE_KINDS,
    applyRoleFilter,
    classifyRole,
    clampPage,
    describeFilter,
    kindOption,
    pageCount,
    pageRows,
    roleBlock,
    type RoleFilter,
    type RoleKind,
    type RoleRow,
} from "./roles-view";

/**
 * The `?roles` panel, in Wolf Manager's layout: a coloured container with a header line, then each role (name, ID,
 * mention, members, staff type and level) between thin lines, and the buttons at the bottom. Its state (the loaded
 * roles, the filter, the page) lives in memory for `SESSION_TTL_MS`, keyed by a short id carried in every button and
 * modal id: a Discord custom id is only 100 characters, too small for the filter itself. Only whoever opened the
 * panel can use it.
 */

const SESSION_TTL_MS = 15 * 60_000;
const COLOR = /^#[0-9a-f]{6}$/i;

export interface RolesSession {
    id: string;
    invokerId: string;
    guildName: string;
    /** The bar down the side: the server's `/top` accent. */
    accent: number;
    rows: RoleRow[];
    staffApiDown: boolean;
    filter: RoleFilter;
    page: number;
    expiresAt: number;
}

const sessions = new Map<string, RolesSession>();

export const ROLES_BUTTON_ID = /^roles:[a-f0-9]{8}:(prev|next|search|filter|reset)$/;
export const ROLES_SEARCH_MODAL_ID = /^roles-search:[a-f0-9]{8}$/;
export const ROLES_FILTER_MODAL_ID = /^roles-filter:[a-f0-9]{8}$/;

export const ROLES_FIELDS = {
    query: "roles-query",
    kinds: "roles-kinds",
    orderMin: "roles-order-min",
    orderMax: "roles-order-max",
    minMembers: "roles-min-members",
    sort: "roles-sort",
} as const;

export function getRolesSession(id: string): RolesSession | null {
    const session = sessions.get(id);
    if (!session) return null;
    if (session.expiresAt < Date.now()) {
        sessions.delete(id);
        return null;
    }
    session.expiresAt = Date.now() + SESSION_TTL_MS;
    return session;
}

/**
 * Loads every role once per panel: member counts from Discord (all members fetched once), staff
 * type and order from the staff API. If the API is down, roles still list — without staff info.
 */
export async function openRolesSession(guild: Guild, invokerId: string): Promise<RolesSession> {
    const [roles, , config] = await Promise.all([
        guild.roles.fetch(),
        guild.members.fetch().catch(() => null),
        ServerConfigRepository.find(guild.id).catch(() => null),
    ]);
    const list = [...roles.values()].filter(role => role.id !== guild.id);
    const staff = await getStaffRoles(guild.id, list.map(role => role.id));

    const rows: RoleRow[] = list.map(role => ({
        id: role.id,
        name: role.name,
        position: role.position,
        members: role.members.size,
        ...classifyRole(
            { id: role.id, managed: role.managed, isBoosterRole: Boolean(role.tags?.premiumSubscriberRole) },
            staff?.get(role.id),
        ),
    }));

    for (const [id, s] of sessions) if (s.expiresAt < Date.now()) sessions.delete(id);

    const accent = config?.topStyle?.accent;
    const session: RolesSession = {
        id: randomBytes(4).toString("hex"),
        invokerId,
        guildName: guild.name,
        accent: parseInt((typeof accent === "string" && COLOR.test(accent) ? accent : TOP_DEFAULT_ACCENT).slice(1), 16),
        rows,
        staffApiDown: staff === null,
        filter: {},
        page: 0,
        expiresAt: Date.now() + SESSION_TTL_MS,
    };
    sessions.set(session.id, session);
    return session;
}

/** The panel message for the session's current filter and page. */
export function renderRolesPanel(session: RolesSession) {
    const rows = applyRoleFilter(session.rows, session.filter);
    session.page = clampPage(session.page, rows.length);
    const pages = pageCount(rows.length);
    const filtered = describeFilter(session.filter);

    const container = new ContainerBuilder().setAccentColor(session.accent);
    container.addTextDisplayComponents(d => d.setContent(`**${L(`| Server Roles - ${escapeMarkdown(session.guildName)} | Total Roles: ${rows.length} | Page ${session.page + 1}/${pages}`, `| رولات السيرفر - ${escapeMarkdown(session.guildName)} | عدد الرولات: ${rows.length} | صفحة ${session.page + 1}/${pages}`)}**`));
    const notes = [
        ...(filtered ? [`-# ${filtered}`] : []),
        ...(session.staffApiDown ? [`-# <:warning:1578749104303902810> ${L("Staff info is unavailable right now, so types and levels may be missing.", "معلومات الإدارة غير متاحة الآن، قد تنقص الأنواع والمستويات.")}`] : []),
    ];
    if (notes.length) container.addTextDisplayComponents(d => d.setContent(notes.join("\n")));

    const onPage = pageRows(rows, session.page);
    if (!onPage.length) container.addTextDisplayComponents(d => d.setContent(L("No roles match.", "ما في رولات تطابق البحث.")));
    for (const row of onPage) {
        container.addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Small));
        container.addTextDisplayComponents(d => d.setContent(roleBlock(row)));
    }

    const id = (action: string) => `roles:${session.id}:${action}`;
    const withEmoji = (button: ButtonBuilder, value: string, fallback: string) => {
        const icon = buttonEmoji(value);
        return icon ? button.setEmoji(icon) : button.setLabel(fallback);
    };
    const labelled = (button: ButtonBuilder, value: string, label: string) => {
        const icon = buttonEmoji(value);
        return (icon ? button.setEmoji(icon) : button).setLabel(label);
    };
    container.addSeparatorComponents(s => s.setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    container.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(
        withEmoji(new ButtonBuilder().setCustomId(id("prev")).setStyle(ButtonStyle.Secondary).setDisabled(session.page === 0), emoji("top_prev"), "<"),
        withEmoji(new ButtonBuilder().setCustomId(id("next")).setStyle(ButtonStyle.Secondary).setDisabled(session.page >= pages - 1), emoji("top_next"), ">"),
        labelled(new ButtonBuilder().setCustomId(id("search")).setStyle(ButtonStyle.Secondary), emoji("roles_search"), L("Search", "بحث")),
        labelled(new ButtonBuilder().setCustomId(id("filter")).setStyle(ButtonStyle.Secondary), emoji("roles_filter"), L("Filter", "فلترة")),
        new ButtonBuilder().setCustomId(id("reset")).setLabel(L("Reset", "إعادة")).setStyle(ButtonStyle.Danger).setDisabled(!filtered),
    ));

    // Text in a V2 message pings what it mentions; the list mentions every role, so nothing may notify.
    return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] as never[] } };
}

export function buildRolesSearchModal(session: RolesSession): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(`roles-search:${session.id}`)
        .setTitle(L("Search roles", "البحث في الرولات"))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(L("Role name or ID", "اسم الرول أو الآيدي"))
                .setDescription(L("Leave empty to clear the search", "اتركه فاضي لإلغاء البحث"))
                .setTextInputComponent(new TextInputBuilder()
                    .setCustomId(ROLES_FIELDS.query)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(100)
                    .setValue(session.filter.query ?? "")),
        );
}

/** The filter form. Every field is optional; it opens filled with the current filter. */
export function buildRolesFilterModal(session: RolesSession): ModalBuilder {
    const { filter } = session;
    const kindOptions: Array<{ label: string; value: RoleKind | "anyStaff"; emoji?: string }> = [
        { label: L("Any staff", "كل الإدارة"), value: "anyStaff" },
        ...ROLE_KINDS.map(value => ({ ...kindOption(value), value })),
    ];
    const text = (id: string, label: string, value: number | undefined, placeholder: string) => new LabelBuilder()
        .setLabel(label)
        .setTextInputComponent(new TextInputBuilder()
            .setCustomId(id)
            .setStyle(TextInputStyle.Short)
            .setRequired(false)
            .setMaxLength(6)
            .setPlaceholder(placeholder)
            .setValue(value !== undefined ? String(value) : ""));

    return new ModalBuilder()
        .setCustomId(`roles-filter:${session.id}`)
        .setTitle(L("Filter roles", "فلترة الرولات"))
        .addLabelComponents(
            new LabelBuilder()
                .setLabel(L("Type", "النوع"))
                .setDescription(L("Pick any number. None means every type", "اختر أي عدد. بدون اختيار يعني كل الأنواع"))
                .setStringSelectMenuComponent(new StringSelectMenuBuilder()
                    .setCustomId(ROLES_FIELDS.kinds)
                    .setRequired(false)
                    .setMinValues(0)
                    .setMaxValues(kindOptions.length)
                    .addOptions(kindOptions.map(o => ({ ...o, default: filter.kinds?.includes(o.value) ?? false })))),
            text(ROLES_FIELDS.orderMin, L("Staff level from", "مستوى الإدارة من"), filter.orderMin, "1"),
            text(ROLES_FIELDS.orderMax, L("Staff level to", "مستوى الإدارة إلى"), filter.orderMax, "10"),
            text(ROLES_FIELDS.minMembers, L("At least this many members", "أقل عدد أعضاء"), filter.minMembers, "5"),
            new LabelBuilder()
                .setLabel(L("Sort by", "الترتيب حسب"))
                .setStringSelectMenuComponent(new StringSelectMenuBuilder()
                    .setCustomId(ROLES_FIELDS.sort)
                    .setRequired(false)
                    .setMinValues(0)
                    .setMaxValues(1)
                    .addOptions(
                        { label: L("Server position (default)", "ترتيب السيرفر (الافتراضي)"), value: "position", default: (filter.sort ?? "position") === "position" },
                        { label: L("Staff level", "مستوى الإدارة"), value: "order", default: filter.sort === "order" },
                        { label: L("Members", "عدد الأعضاء"), value: "members", default: filter.sort === "members" },
                    )),
        );
}
