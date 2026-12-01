import { randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import {
    DELETED_FORMAT, type AttachmentSnapshot, type ComponentSnapshot, type DeletedAuthor, type DeletedMessagesDoc, type EmbedSummary,
    type ReactionEmoji, type SavedMessage, type TranscriptMessageView, type TranscriptUser,
} from "@typings/deleted-messages";

/**
 * Message copies for the bulk delete log. Every message a person sends in a server with Logging on is kept in Redis
 * for 3 days from when it was sent (`msg:c:<channel>:<message>`), so a purge can show what it removed even when
 * discord.js no longer had the message. On a bulk delete the copies become one page (robtic.org/discord/deleted/<id>),
 * in the ticket transcript viewer's format. The mapper is the Tickets bot's transcript mapper, trimmed.
 */

export const COPY_TTL_S = 3 * 24 * 60 * 60;
export const COPY_TEXT_MAX = 4000;
/** Limits, so no copy and no page can grow without end (a page must stay far under Mongo's 16 MB). */
export const REACTORS_MAX = 100;
export const EDITS_MAX = 10;
export const PAGE_MAX_BYTES = 2_000_000;
/** How long a bulk delete waits for Redis: well inside the audit log's 3 s correlation window. */
export const BULK_REDIS_TIMEOUT_MS = 750;

export const copyKey = (channelId: string, messageId: string) => `msg:c:${channelId}:${messageId}`;

/** Seconds left of the 3 days since the message was sent; 0 when they are over. */
export function ttlFor(createdAtMs: number, now = Date.now()): number {
    return Math.max(0, COPY_TTL_S - Math.floor((now - createdAtMs) / 1000));
}

const ALPHABET = "abcdefghijkmnopqrstuvwxyz23456789";
/** `dl_` + 32 characters without look-alikes (about 160 bits), like transcript ids. */
export const newPageId = () => `dl_${[...randomBytes(32)].map((b) => ALPHABET[b % ALPHABET.length]).join("")}`;

/* ---------------------------------------------------------------- mapper */

/** The message fields read here (discord.js Message), structural so the checks need no gateway. */
export interface CopyMessageLike {
    id: string;
    channelId: string;
    guildId: string | null;
    partial: boolean;
    content: string | null;
    type: number | null;
    flags?: { bitfield: number } | null;
    createdTimestamp?: number | null;
    editedTimestamp: number | null;
    reference?: { messageId?: string | undefined } | null;
    system?: boolean | null;
    author?: { id: string; username: string; globalName?: string | null; bot: boolean; displayAvatarURL?: () => string } | null;
    member?: { displayName?: string | null } | null;
    mentions?: { users: { keys(): Iterable<string> }; roles: { keys(): Iterable<string> }; channels: { keys(): Iterable<string> }; everyone: boolean } | null;
    embeds?: readonly {
        data?: { type?: string };
        title: string | null;
        url: string | null;
        description?: string | null;
        color?: number | null;
        timestamp?: string | null;
        author?: { name: string; url?: string | null; iconURL?: string | null } | null;
        footer?: { text: string; iconURL?: string | null } | null;
        image: unknown;
        thumbnail: unknown;
        fields: readonly unknown[];
    }[];
    components?: readonly unknown[] | null;
    stickers?: { values(): Iterable<{ id: string; name: string; format?: number | null }> } | null;
    attachments?: {
        values(): Iterable<{
            id: string; url: string; proxyURL?: string | null; name: string; contentType: string | null; size: number; width: number | null; height: number | null;
            duration?: number | null; waveform?: string | null; spoiler: boolean; description: string | null;
        }>;
    } | null;
    reactions?: { cache: { values(): Iterable<{ emoji: { id: string | null; name: string | null; animated?: boolean | null }; users: { cache: { keys(): Iterable<string> } } }> } } | null;
}

const LIMITS = { title: 256, description: 4096, fieldName: 256, fieldValue: 1024, fields: 25, footer: 2048, author: 256 } as const;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;
const cut = (v: string | null | undefined, max: number): string | null => (typeof v === "string" ? v.slice(0, max) : null);
const mediaUrl = (m: unknown): string | null => {
    const x = m as { url?: unknown; proxyURL?: unknown } | null;
    return typeof x?.url === "string" ? x.url : typeof x?.proxyURL === "string" ? x.proxyURL : null;
};
const iso = (ms: number | null | undefined): string | null => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null);

function toEmbed(e: NonNullable<CopyMessageLike["embeds"]>[number]): EmbedSummary {
    const fields = (e.fields ?? [])
        .filter((f): f is { name: string; value: string; inline?: boolean } => !!f && typeof (f as { name?: unknown }).name === "string")
        .slice(0, LIMITS.fields)
        .map((f) => ({ name: f.name.slice(0, LIMITS.fieldName), value: String(f.value ?? "").slice(0, LIMITS.fieldValue), inline: Boolean(f.inline) }));
    return {
        type: e.data?.type ?? null,
        title: cut(e.title, LIMITS.title),
        url: e.url ?? null,
        hasImage: Boolean(e.image),
        hasThumbnail: Boolean(e.thumbnail),
        fieldCount: e.fields?.length ?? 0,
        description: cut(e.description, LIMITS.description),
        color: typeof e.color === "number" ? e.color : null,
        timestamp: e.timestamp ?? null,
        author: e.author?.name ? { name: e.author.name.slice(0, LIMITS.author), url: e.author.url ?? null, iconUrl: e.author.iconURL ?? null } : null,
        footer: e.footer?.text ? { text: e.footer.text.slice(0, LIMITS.footer), iconUrl: e.footer.iconURL ?? null } : null,
        imageUrl: mediaUrl(e.image),
        thumbnailUrl: mediaUrl(e.thumbnail),
        fields,
    };
}

/* Components (classic rows and Components V2), bounded — the Tickets bot's snapshotComponents. */
const T = { actionRow: 1, button: 2, stringSelect: 3, userSelect: 5, roleSelect: 6, mentionableSelect: 7, channelSelect: 8, section: 9, textDisplay: 10, thumbnail: 11, mediaGallery: 12, file: 13, separator: 14, container: 17 } as const;
type Raw = Record<string, unknown>;
const str = (v: unknown, max = 512): string | null => (typeof v === "string" ? v.slice(0, max) : null);
const media = (v: unknown): string | null => {
    const m = v as { url?: unknown; proxy_url?: unknown } | undefined;
    return str(m?.url, 2000) ?? str(m?.proxy_url, 2000);
};
const emojiText = (v: unknown): string | null => {
    const e = v as { id?: string | null; name?: string | null; animated?: boolean } | undefined;
    if (!e?.name) return null;
    return e.id ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : e.name;
};

function component(raw: Raw, depth: number): ComponentSnapshot | null {
    const children = (key: string) => (depth >= 4 ? [] : ((raw[key] as Raw[] | undefined) ?? []).slice(0, 40).map((c) => component(c, depth + 1)).filter((c): c is ComponentSnapshot => c !== null));
    switch (raw.type) {
        case T.container: return { type: "container", accentColor: typeof raw.accent_color === "number" ? raw.accent_color : null, spoiler: raw.spoiler === true, children: children("components") };
        case T.textDisplay: return { type: "text", content: str(raw.content, 4000) ?? "" };
        case T.section: return { type: "section", children: children("components"), accessory: raw.accessory ? component(raw.accessory as Raw, depth + 1) : null };
        case T.separator: return { type: "separator", divider: raw.divider !== false };
        case T.actionRow: return { type: "actionRow", children: children("components") };
        case T.button: return { type: "button", label: str(raw.label, 80), style: typeof raw.style === "number" ? raw.style : null, url: str(raw.url, 2000), emoji: emojiText(raw.emoji), disabled: raw.disabled === true };
        case T.stringSelect: case T.userSelect: case T.roleSelect: case T.mentionableSelect: case T.channelSelect:
            return { type: "select", label: str(raw.placeholder, 150), disabled: raw.disabled === true };
        case T.thumbnail: return { type: "thumbnail", mediaUrls: [media(raw.media)].filter((u): u is string => !!u), spoiler: raw.spoiler === true };
        case T.mediaGallery: return { type: "gallery", mediaUrls: ((raw.items as Raw[] | undefined) ?? []).slice(0, 10).map((i) => media(i.media)).filter((u): u is string => !!u) };
        case T.file: return { type: "file", mediaUrls: [media(raw.file)].filter((u): u is string => !!u), spoiler: raw.spoiler === true };
        default: return null;
    }
}

function components(raw: readonly unknown[] | null | undefined): ComponentSnapshot[] {
    return (raw ?? [])
        .slice(0, 40)
        .map((c) => (c && typeof (c as { toJSON?: unknown }).toJSON === "function" ? (c as { toJSON(): unknown }).toJSON() : c))
        .map((c) => (c && typeof c === "object" ? component(c as Raw, 0) : null))
        .filter((c): c is ComponentSnapshot => c !== null);
}

/** A discord.js message as a copy. A partial message gives null text and lists what is missing. */
export function toSavedMessage(m: CopyMessageLike): SavedMessage {
    const incomplete: string[] = [];
    if (m.partial || m.content === null) incomplete.push("content");
    if (!m.author) incomplete.push("author");
    const voice = ((m.flags?.bitfield ?? 0) & (1 << 13)) !== 0;
    const attachments: AttachmentSnapshot[] = m.attachments
        ? [...m.attachments.values()].map((a) => ({
            id: a.id, url: a.url, proxyUrl: a.proxyURL ?? null, filename: a.name, contentType: a.contentType ?? null, size: a.size,
            width: a.width ?? null, height: a.height ?? null, durationSeconds: a.duration ?? null, spoiler: a.spoiler, description: a.description ?? null,
            isImage: a.contentType ? a.contentType.toLowerCase().startsWith("image/") : IMAGE_EXT.test(a.name),
            isVoiceMessage: voice && (a.contentType?.startsWith("audio/") ?? true), waveform: a.waveform ?? null,
        }))
        : [];
    const author: TranscriptUser | null = m.author
        ? {
            id: m.author.id,
            username: m.author.username ?? null,
            displayName: m.member?.displayName ?? m.author.globalName ?? m.author.username ?? null,
            avatarUrl: m.author.displayAvatarURL?.() ?? null,
            bot: m.author.bot,
        }
        : null;
    const reactions = m.reactions
        ? [...m.reactions.cache.values()]
            .filter((r) => r.emoji.name)
            .map((r) => ({ emoji: { id: r.emoji.id ?? null, name: r.emoji.name!, animated: Boolean(r.emoji.animated) }, userIds: [...r.users.cache.keys()].slice(0, REACTORS_MAX) }))
        : [];
    return {
        messageId: m.id,
        authorId: m.author?.id ?? null,
        author,
        content: m.partial ? null : cut(m.content, COPY_TEXT_MAX),
        createdAt: iso(m.createdTimestamp),
        editedAt: iso(m.editedTimestamp),
        deleted: false,
        deletedAt: null,
        revision: 0,
        referenceMessageId: m.reference?.messageId ?? null,
        isBot: Boolean(m.author?.bot),
        isSystem: Boolean(m.system),
        mentions: m.mentions
            ? { users: [...m.mentions.users.keys()], roles: [...m.mentions.roles.keys()], channels: [...m.mentions.channels.keys()], everyone: m.mentions.everyone }
            : { users: [], roles: [], channels: [], everyone: false },
        embeds: (m.embeds ?? []).map(toEmbed),
        components: components(m.components),
        stickers: m.stickers ? [...m.stickers.values()].map((s) => ({ id: s.id, name: s.name, formatType: s.format ?? null })) : [],
        reactions,
        attachments,
        incompleteFields: incomplete,
        editHistory: [],
    };
}

/* ---------------------------------------------------------------- store */

/** Saves a copy for what is left of its 3 days; nothing when they are over. */
export async function saveCopy(redis: Pick<Redis, "set">, s: SavedMessage, channelId: string, now = Date.now()): Promise<void> {
    const ttl = ttlFor(s.createdAt ? Date.parse(s.createdAt) : now, now);
    if (ttl <= 0) return;
    await redis.set(copyKey(channelId, s.messageId), JSON.stringify(s), "EX", ttl);
}

const parse = (raw: string | null): SavedMessage | null => {
    if (!raw) return null;
    try { return JSON.parse(raw) as SavedMessage; } catch { return null; }
};

/** Changes a copy in place, keeping its expiry. A message without a copy is left alone. */
export async function updateCopy(redis: Pick<Redis, "get" | "set">, channelId: string, messageId: string, fn: (s: SavedMessage) => SavedMessage): Promise<void> {
    const key = copyKey(channelId, messageId);
    const s = parse(await redis.get(key));
    if (!s) return;
    await redis.set(key, JSON.stringify(fn(s)), "KEEPTTL");
}

export async function readCopies(redis: Pick<Redis, "mget">, channelId: string, ids: string[]): Promise<Map<string, SavedMessage>> {
    const out = new Map<string, SavedMessage>();
    if (!ids.length) return out;
    const raws = await redis.mget(ids.map((id) => copyKey(channelId, id)));
    raws.forEach((raw, i) => {
        const s = parse(raw);
        if (s) out.set(ids[i]!, s);
    });
    return out;
}

const sameEmoji = (a: ReactionEmoji, b: ReactionEmoji) => (a.id ? a.id === b.id : !b.id && a.name === b.name);

/** One reaction added or removed; an emoji nobody uses any more is dropped. */
export function applyReaction(s: SavedMessage, emoji: ReactionEmoji, userId: string, added: boolean): SavedMessage {
    const list = (s.reactions ?? []).map((r) => ({ emoji: r.emoji, userIds: [...r.userIds] }));
    let r = list.find((x) => sameEmoji(x.emoji, emoji));
    if (added) {
        if (!r) list.push((r = { emoji, userIds: [] }));
        if (!r.userIds.includes(userId) && r.userIds.length < REACTORS_MAX) r.userIds.push(userId);
    } else if (r) {
        r.userIds = r.userIds.filter((id) => id !== userId);
    }
    return { ...s, reactions: list.filter((x) => x.userIds.length > 0) };
}

/**
 * An edit: new text goes into the history (only the last EDITS_MAX kept); the same text (an embed loading, a file
 * finishing) only refreshes embeds, files and components.
 */
export function applyEdit(s: SavedMessage, now: SavedMessage): SavedMessage {
    if (now.content === s.content) return { ...s, embeds: now.embeds, attachments: now.attachments, components: now.components };
    return {
        ...now,
        author: now.author ?? s.author,
        reactions: s.reactions,
        revision: s.revision + 1,
        editHistory: [...s.editHistory, { at: now.editedAt, before: s.content, after: now.content }].slice(-EDITS_MAX),
    };
}

/* ---------------------------------------------------------------- the page */

export interface DeletedPageInput {
    id: string;
    guild: DeletedMessagesDoc["guild"];
    channel: DeletedMessagesDoc["channel"];
    deletedIds: string[];
    /** Copies from Redis; they win over the cache (they follow edits and reactions). */
    copies: Map<string, SavedMessage>;
    /** discord.js's cached messages, as copies. */
    cached: Map<string, SavedMessage>;
    now?: number;
}

/** The page for one bulk delete, and who lost messages (most first). */
export function buildDeletedPage(input: DeletedPageInput): { page: DeletedMessagesDoc; authors: DeletedAuthor[] } {
    const found: SavedMessage[] = [];
    const missingIds: string[] = [];
    for (const id of input.deletedIds) {
        const s = input.copies.get(id) ?? input.cached.get(id);
        if (s) found.push(s);
        else missingIds.push(id);
    }
    found.sort((a, b) => (Date.parse(a.createdAt ?? "") || 0) - (Date.parse(b.createdAt ?? "") || 0));

    const users: Record<string, TranscriptUser> = {};
    const counts = new Map<string, DeletedAuthor>();
    const messages: TranscriptMessageView[] = found.map(({ author, ...view }) => {
        if (author) {
            users[author.id] = author;
            const a = counts.get(author.id) ?? { id: author.id, name: author.displayName ?? author.username ?? author.id, count: 0 };
            a.count++;
            counts.set(author.id, a);
        }
        return view;
    });

    return {
        page: fitPage({
            format: DELETED_FORMAT,
            id: input.id,
            generatedAt: new Date(input.now ?? Date.now()).toISOString(),
            guild: input.guild,
            channel: input.channel,
            count: input.deletedIds.length,
            missing: missingIds.length,
            missingIds: missingIds.slice(0, 100),
            users,
            messages,
        }),
        authors: [...counts.values()].sort((a, b) => b.count - a.count),
    };
}

const sizeOf = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/**
 * Keeps a page under PAGE_MAX_BYTES, cutting the least useful first: edit histories, then who reacted (the emoji
 * stay), then long text, embeds and components. Every message stays; the page says it was trimmed.
 */
export function fitPage(page: DeletedMessagesDoc, max = PAGE_MAX_BYTES): DeletedMessagesDoc {
    if (sizeOf(page) <= max) return page;
    const steps: ((m: TranscriptMessageView) => TranscriptMessageView)[] = [
        (m) => ({ ...m, editHistory: [] }),
        (m) => ({ ...m, reactions: (m.reactions ?? []).map((r) => ({ emoji: r.emoji, userIds: r.userIds.slice(0, 1) })) }),
        (m) => ({ ...m, content: m.content ? m.content.slice(0, 1000) : m.content, embeds: m.embeds.map((e) => ({ ...e, description: e.description ? e.description.slice(0, 300) : e.description, fields: [] })) }),
        (m) => ({ ...m, content: m.content ? m.content.slice(0, 200) : m.content, embeds: [], components: [] }),
    ];
    let out = { ...page, truncated: true };
    for (const step of steps) {
        out = { ...out, messages: out.messages.map(step) };
        if (sizeOf(out) <= max) return out;
    }
    // Still too big (thousands of ids?): keep the newest messages that fit.
    while (out.messages.length && sizeOf(out) > max) out = { ...out, messages: out.messages.slice(1) };
    return out;
}
