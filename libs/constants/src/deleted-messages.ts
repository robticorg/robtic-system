import { randomBytes } from "node:crypto";
import {
    DELETED_FORMAT, type CopyDoc, type CopyOp, type DeletedAuthor, type DeletedMessagesDoc, type ReactionEmoji, type SavedMessage,
    type TranscriptMessageView, type TranscriptUser,
} from "@typings/deleted-messages";

/**
 * The bulk delete log's pure parts, shared by the bot and the worker. Copies of every message (servers with Logging on)
 * live in MongoDB (robtic_audit.message_copies) for 3 days from when they were sent. Redis only carries them there
 * (the `msg:copies` stream), so nothing the bot does waits on the database. On a bulk delete the worker turns the
 * copies into one page (robtic.org/discord/deleted/<id>), in the ticket transcript viewer's format.
 */

export const COPY_TTL_MS = 3 * 24 * 60 * 60 * 1000;
export const COPY_TEXT_MAX = 4000;
/** Limits, so no copy and no page can grow without end (a page must stay far under Mongo's 16 MB). */
export const REACTORS_MAX = 100;
export const EDITS_MAX = 10;
export const PAGE_MAX_BYTES = 2_000_000;

export const copyId = (channelId: string, messageId: string) => `${channelId}:${messageId}`;

/** When a copy goes: 3 days after the message was sent (now, when the time is unknown). */
export function copyExpiry(createdAt: string | null, now = Date.now()): Date {
    const sent = createdAt ? Date.parse(createdAt) : NaN;
    return new Date((Number.isFinite(sent) ? sent : now) + COPY_TTL_MS);
}

const ALPHABET = "abcdefghijkmnopqrstuvwxyz23456789";
/** `dl_` + 32 characters without look-alikes (about 160 bits), like transcript ids. */
export const newPageId = () => `dl_${[...randomBytes(32)].map((b) => ALPHABET[b % ALPHABET.length]).join("")}`;

const sameEmoji = (a: ReactionEmoji, b: ReactionEmoji) => (a.id ? a.id === b.id : !b.id && a.name === b.name);

/** One reaction added or removed (at most REACTORS_MAX people kept per emoji); an emoji nobody uses is dropped. */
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

/**
 * Applies stream ops, in order, to the copies they touch (`existing`, by copy id; changed in place). Returns what to
 * write and what to delete. A change to a message with no copy (sent before, or in a server without Logging) is ignored.
 */
export function applyCopyOps(existing: Map<string, CopyDoc>, ops: CopyOp[], now = Date.now()): { upserts: CopyDoc[]; deletes: string[] } {
    const touched = new Set<string>();
    const deleted = new Set<string>();
    for (const o of ops) {
        if (o.op === "save") {
            const id = copyId(o.channelId, o.msg.messageId);
            const expiresAt = copyExpiry(o.msg.createdAt, now);
            if (expiresAt.getTime() <= now) continue;
            existing.set(id, { _id: id, guildId: o.guildId, channelId: o.channelId, expiresAt, msg: o.msg });
            touched.add(id);
            deleted.delete(id);
            continue;
        }
        if (o.op === "delete") {
            for (const m of o.messageIds) {
                const id = copyId(o.channelId, m);
                existing.delete(id);
                touched.delete(id);
                deleted.add(id);
            }
            continue;
        }
        const id = copyId(o.channelId, o.messageId);
        const doc = existing.get(id);
        if (!doc) continue;
        if (o.op === "edit") doc.msg = applyEdit(doc.msg, o.msg);
        else if (o.op === "react") doc.msg = applyReaction(doc.msg, o.emoji, o.userId, o.added);
        else doc.msg = { ...doc.msg, reactions: o.emoji ? (doc.msg.reactions ?? []).filter((r) => !sameEmoji(r.emoji, o.emoji!)) : [] };
        touched.add(id);
    }
    return { upserts: [...touched].map((id) => existing.get(id)!).filter(Boolean), deletes: [...deleted] };
}

/** The copy ids a batch of ops needs to read first. */
export function copyIdsOf(ops: CopyOp[]): string[] {
    const ids = new Set<string>();
    for (const o of ops) if (o.op === "edit" || o.op === "react" || o.op === "unreact") ids.add(copyId(o.channelId, o.messageId));
    return [...ids];
}

/* ---------------------------------------------------------------- the page */

export interface DeletedPageInput {
    id: string;
    guild: DeletedMessagesDoc["guild"];
    channel: DeletedMessagesDoc["channel"];
    /** The people's messages the purge removed (bots' are left out, as from the message log). */
    deletedIds: string[];
    /** Copies from MongoDB; they win over the cache (they follow edits and reactions). */
    copies: Map<string, SavedMessage>;
    /** discord.js's cached messages, as copies. */
    cached: Map<string, SavedMessage>;
    /** Discord's count (bots' messages included); deletedIds.length when not given. */
    count?: number;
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
        return { ...view, reactions: (view.reactions ?? []).map((r) => ({ emoji: r.emoji, userIds: r.userIds.slice(0, REACTORS_MAX) })) };
    });

    return {
        page: fitPage({
            format: DELETED_FORMAT,
            id: input.id,
            generatedAt: new Date(input.now ?? Date.now()).toISOString(),
            guild: input.guild,
            channel: input.channel,
            count: input.count ?? input.deletedIds.length,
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
    while (out.messages.length && sizeOf(out) > max) out = { ...out, messages: out.messages.slice(1) };
    return out;
}
