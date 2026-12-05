// Temp voice (Documents/temp_voice.md): members join a hub and get their own voice room, managed from a board.
// The settings are written by the Robtic Voice dashboard (`tempvoicesettings`, its shapes mirror robtic-discord
// libs/shared/src/temp-voice.ts); this file holds the rules that need no Discord or database, checked by
// scripts/temp-voice-check.ts. The bot side is apps/bot/src/features/tempvoice.

import { appEmoji } from "./app-emojis";

export const TV_LIMITS = { hubs: 5, rooms: 50, name: 100, userLimit: 99, delay: 300 } as const;

export const TV_ACTIONS = [
    "rename", "limit", "status", "bitrate", "region",
    "lock", "hide", "chat",
    "trust", "block", "kick", "invite",
    "music", "claim", "transfer", "delete", "reset",
] as const;
export type TvAction = (typeof TV_ACTIONS)[number];

/** The board's button rows, as the dashboard draws them (Room · Privacy · People · Music and owner). */
export const TV_ROWS: readonly (readonly TvAction[])[] = [
    ["rename", "limit", "status", "bitrate", "region"],
    ["lock", "hide", "chat"],
    ["trust", "block", "kick", "invite"],
    ["music", "claim", "transfer", "delete", "reset"],
];

export const TV_ACTION_NAME: Record<TvAction, string> = {
    rename: "Rename", limit: "User limit", status: "Voice status", bitrate: "Bitrate", region: "Region",
    lock: "Lock", hide: "Hide", chat: "Lock chat", trust: "Trust", block: "Block", kick: "Kick", invite: "Invite",
    music: "Bring music", claim: "Claim", transfer: "Transfer", delete: "Delete room", reset: "Reset my settings",
};

export type TvButtonStyle = "primary" | "secondary" | "success" | "danger";
export interface TvControlItem { shown: boolean; label: string; emoji: string; style: TvButtonStyle; description: string; placement?: "button" | "menu" }
export interface TvControls { display: "buttons" | "menu"; placeholder: string; items: Record<TvAction, TvControlItem>; rows?: TvAction[][]; menu?: TvAction[] }

export interface TvHub {
    id: string;
    name: string;
    joinChannelId: string | null;
    categoryId: string | null;
    pattern: string;
    userLimit: number;
    bitrate: number;
    deleteDelay: number;
    roleIds: string[];
    ownerRoleId?: string | null;
    boardPlacement: "room" | "fixed";
    boardChannelId: string | null;
    music: boolean;
}
export interface TvRules { staffRoleId: string | null; bannedWords: string[]; remember: boolean }

/** A room's name from its hub's pattern: {user} = the owner's name, {count} = its number in the hub. */
export function roomName(pattern: string, user: string, count: number): string {
    const name = pattern.replaceAll("{user}", user).replaceAll("{count}", String(count)).trim() || user;
    return name.slice(0, TV_LIMITS.name);
}

/** Why a room name can't be used (empty, or has a blocked word as a whole word), or null. */
export function nameProblem(name: string, bannedWords: readonly string[]): string | null {
    const n = name.trim();
    if (!n) return "The name can't be empty.";
    const lower = n.toLowerCase();
    for (const w of bannedWords) {
        const word = w.trim().toLowerCase();
        if (!word) continue;
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u");
        if (re.test(lower)) return "That name has a word this server doesn't allow.";
    }
    return null;
}

/** {count} for a new room: the smallest number the hub's open rooms don't use. */
export function nextRoomNumber(used: readonly number[]): number {
    const set = new Set(used);
    let n = 1;
    while (set.has(n)) n++;
    return n;
}

/**
 * Why this person can't press this control, or null when they can. The owner and the staff role may use every shown
 * control; Claim is for someone else in the room once the owner has left. A hidden control is refused everywhere,
 * even on an old board.
 */
export function canUseControl(c: { action: TvAction; userId: string; ownerId: string; isStaff: boolean; ownerInRoom: boolean; inRoom: boolean; shown: boolean }): string | null {
    if (!c.shown) return "That control is turned off on this server.";
    if (c.action === "claim") {
        if (c.userId === c.ownerId) return "It's already your room.";
        if (!c.inRoom) return "Join the room first.";
        if (c.ownerInRoom && !c.isStaff) return "The owner is still in the room.";
        return null;
    }
    if (c.userId === c.ownerId || c.isStaff) return null;
    return "Only the room's owner can do that.";
}

const placementOf = (c: TvControls, it: TvControlItem) => it.placement ?? (c.display === "menu" ? "menu" : "button");

export const TV_ROW_MAX = 5;

/**
 * Button rows from an order (robtic-discord libs/shared/src/music.ts arrangeRows): only these buttons, each once, at
 * most 5 a row (a longer row is split); buttons the order leaves out join the last row, or a new one when it's full.
 */
export function arrangeRows(buttons: readonly TvAction[], order: readonly (readonly TvAction[])[]): TvAction[][] {
    const seen = new Set<TvAction>();
    const out: TvAction[][] = [];
    for (const r of order) {
        const row = (Array.isArray(r) ? r : []).filter((a) => buttons.includes(a) && !seen.has(a) && (seen.add(a), true));
        for (let i = 0; i < row.length; i += TV_ROW_MAX) out.push(row.slice(i, i + TV_ROW_MAX));
    }
    for (const a of buttons) {
        if (seen.has(a)) continue;
        const last = out[out.length - 1];
        if (last && last.length < TV_ROW_MAX) last.push(a);
        else out.push([a]);
    }
    return out;
}

/** Controls in a saved order: the ones it names first, as it names them; the rest after, as they came. */
export function orderBy(list: readonly TvAction[], order?: readonly TvAction[]): TvAction[] {
    const o = Array.isArray(order) ? order : [];
    const rank = (a: TvAction) => { const i = o.indexOf(a); return i < 0 ? o.length + list.indexOf(a) : i; };
    return [...list].sort((x, y) => rank(x) - rank(y));
}

/** Which shown controls the board draws: buttons in the server's order (else the dashboard's rows), the rest in one menu (in the server's order too). */
export function boardLayout(c: TvControls, hub: { music: boolean }): { rows: TvAction[][]; menu: TvAction[] } {
    const use = (a: TvAction) => Boolean(c.items[a]?.shown) && (a !== "music" || hub.music);
    const isButton = (a: TvAction) => placementOf(c, c.items[a]!) === "button";
    return {
        rows: arrangeRows(TV_ACTIONS.filter((a) => use(a) && isButton(a)), Array.isArray(c.rows) ? c.rows : TV_ROWS),
        menu: orderBy(TV_ACTIONS.filter((a) => use(a) && !isButton(a)), c.menu),
    };
}

export type TvPermission = "Connect" | "ViewChannel" | "SendMessages" | "Speak" | "Stream" | "MoveMembers" | "ManageChannels" | "ManageRoles";
export interface TvOverwrite { id: string; allow: TvPermission[]; deny: TvPermission[] }

/**
 * A room's permission overwrites from its state. The bot and the owner are always in; the staff role can join;
 * locked = everyone can't connect, hidden = can't see, chat locked = can't write; trusted people get through a lock
 * or hide; blocked people can't connect or see it.
 */
export function roomOverwrites(s: { everyoneId: string; ownerId: string; botId: string; staffRoleId: string | null; locked: boolean; hidden: boolean; chatLocked: boolean; trusted: readonly string[]; blocked: readonly string[] }): TvOverwrite[] {
    const everyoneDeny: TvPermission[] = [];
    if (s.locked) everyoneDeny.push("Connect");
    if (s.hidden) everyoneDeny.push("ViewChannel");
    if (s.chatLocked) everyoneDeny.push("SendMessages");
    const out: TvOverwrite[] = [
        { id: s.everyoneId, allow: [], deny: everyoneDeny },
        { id: s.botId, allow: ["Connect", "ViewChannel", "SendMessages", "ManageChannels", "ManageRoles", "MoveMembers"], deny: [] },
        { id: s.ownerId, allow: ["Connect", "ViewChannel", "SendMessages", "Speak", "Stream", "MoveMembers"], deny: [] },
    ];
    if (s.staffRoleId) out.push({ id: s.staffRoleId, allow: ["Connect", "ViewChannel", "SendMessages"], deny: [] });
    for (const id of s.trusted) if (id !== s.ownerId && !s.blocked.includes(id)) out.push({ id, allow: ["Connect", "ViewChannel", "SendMessages"], deny: [] });
    for (const id of s.blocked) if (id !== s.ownerId) out.push({ id, allow: [], deny: ["Connect", "ViewChannel"] });
    return out;
}

const RENAME_WINDOW_MS = 10 * 60_000;
/** Discord allows 2 renames per channel every 10 minutes: how long until the next one is allowed (0 = now). */
export function renameWaitMs(recent: readonly number[], now: number): number {
    const inWindow = recent.filter((t) => now - t < RENAME_WINDOW_MS).sort((a, b) => a - b);
    if (inWindow.length < 2) return 0;
    return RENAME_WINDOW_MS - (now - inWindow[inWindow.length - 2]!);
}

const item = (label: string, emoji: string, style: TvButtonStyle, description: string, shown = true): TvControlItem => ({ shown, label, emoji, style, description });

/** The board's controls when a server hasn't changed them (the dashboard's defaults). */
export const defaultTvControls = (): TvControls => ({
    display: "buttons",
    placeholder: "Manage your room",
    items: {
        rename: item("", appEmoji("edit"), "secondary", "Give the room a new name"),
        limit: item("", appEmoji("group"), "secondary", "How many people can join"),
        status: item("", appEmoji("message"), "secondary", "The text under the room’s name"),
        bitrate: item("", appEmoji("configuration"), "secondary", "Sound quality"),
        region: item("", appEmoji("location"), "secondary", "Voice server region", false),
        lock: item("", appEmoji("padlock"), "secondary", "Lock or unlock the room"),
        hide: item("", appEmoji("hide"), "secondary", "Hide or show the room"),
        chat: item("", appEmoji("securemessage"), "secondary", "Lock or unlock the chat"),
        trust: item("", appEmoji("usercheck"), "success", "Let someone in when locked"),
        block: item("", appEmoji("userremove"), "danger", "Keep someone out"),
        kick: item("", appEmoji("userminus"), "secondary", "Remove someone from the room"),
        invite: item("", appEmoji("useradd"), "primary", "Invite someone in"),
        music: item("", "🎵", "primary", "Call a music bot into the room"),
        claim: item("", appEmoji("user"), "secondary", "Take the room when the owner left"),
        transfer: item("", appEmoji("useredit"), "secondary", "Give the room to someone"),
        delete: item("", appEmoji("trash"), "danger", "Delete the room"),
        reset: item("", appEmoji("replay"), "secondary", "Forget my saved settings", false),
    },
});

/**
 * Earlier defaults, per control: [label, emoji]. A server that saved its board while one of these was the default
 * still has it stored; it is shown as today's default instead (the owner never picked it).
 */
export const TV_OLD_DEFAULTS: Record<TvAction, readonly (readonly [string, string])[]> = {
    rename: [["Rename", "✏️"], ["", "✏️"]],
    limit: [["Limit", "👥"]],
    status: [["Status", "💬"], ["", "💬"]],
    bitrate: [["Bitrate", "🎚️"], ["", "🎚️"]],
    region: [["Region", "🌍"], ["", "🌍"]],
    lock: [["Lock", "🔒"], ["", "🔒"]],
    hide: [["Hide", "👁️"], ["", "👁️"]],
    chat: [["Chat", "💭"], ["", "💭"]],
    trust: [["Trust", "✅"]],
    block: [["Block", "⛔"]],
    kick: [["Kick", "👢"]],
    invite: [["Invite", "📨"]],
    music: [["Bring music", "🎵"]],
    claim: [["Claim", "👑"]],
    transfer: [["Transfer", "🔁"]],
    delete: [["Delete", "🗑️"], ["", "🗑️"]],
    reset: [["Reset", "♻️"], ["", "♻️"]],
};

/** A saved control with an earlier default emoji gets today's; its earlier default label goes too (emoji only now). */
export function upgradeTvItem(a: TvAction, saved: Partial<TvControlItem>, d: TvControlItem): Partial<TvControlItem> {
    const old = TV_OLD_DEFAULTS[a] ?? [];
    const emoji = typeof saved.emoji === "string" ? saved.emoji.trim() : undefined;
    if (emoji === undefined || !old.some(([, e]) => e === emoji)) return saved;
    const label = typeof saved.label === "string" ? saved.label.trim() : undefined;
    const oldLabel = label !== undefined && old.some(([l, e]) => l === label && e === emoji);
    return { ...saved, emoji: d.emoji, ...(oldLabel ? { label: d.label } : {}) };
}

/** Controls as saved, over the defaults (a control added later gets its default, an earlier default today's). */
export function resolveTvControls(raw: unknown): TvControls {
    const d = defaultTvControls();
    const c = (raw ?? {}) as Partial<TvControls>;
    const items = { ...d.items };
    const saved = (c.items ?? {}) as Partial<Record<TvAction, Partial<TvControlItem>>>;
    for (const a of TV_ACTIONS) items[a] = { ...d.items[a], ...upgradeTvItem(a, saved[a] ?? {}, d.items[a]) };
    const rows = Array.isArray(c.rows) ? c.rows.filter(Array.isArray).map((r) => r.filter((a): a is TvAction => (TV_ACTIONS as readonly string[]).includes(a))) : undefined;
    const menu = Array.isArray(c.menu) ? c.menu.filter((a): a is TvAction => (TV_ACTIONS as readonly string[]).includes(a)) : undefined;
    return { display: c.display === "menu" ? "menu" : "buttons", placeholder: typeof c.placeholder === "string" ? c.placeholder : d.placeholder, items, ...(rows ? { rows } : {}), ...(menu ? { menu } : {}) };
}

/** A hub as saved, made safe to use (missing fields get the dashboard's defaults). */
export function resolveTvHub(raw: Partial<TvHub>): TvHub | null {
    if (!raw || typeof raw.id !== "string") return null;
    const num = (v: unknown, d: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d);
    return {
        id: raw.id,
        name: String(raw.name ?? "Hub"),
        joinChannelId: typeof raw.joinChannelId === "string" ? raw.joinChannelId : null,
        categoryId: typeof raw.categoryId === "string" ? raw.categoryId : null,
        pattern: typeof raw.pattern === "string" && raw.pattern.trim() ? raw.pattern : "{user}’s room",
        userLimit: num(raw.userLimit, 0, 0, TV_LIMITS.userLimit),
        bitrate: num(raw.bitrate, 64, 8, 384),
        deleteDelay: num(raw.deleteDelay, 0, 0, TV_LIMITS.delay),
        roleIds: Array.isArray(raw.roleIds) ? raw.roleIds.filter((r): r is string => typeof r === "string") : [],
        ownerRoleId: typeof raw.ownerRoleId === "string" ? raw.ownerRoleId : null,
        boardPlacement: raw.boardPlacement === "fixed" ? "fixed" : "room",
        boardChannelId: typeof raw.boardChannelId === "string" ? raw.boardChannelId : null,
        music: raw.music !== false,
    };
}
