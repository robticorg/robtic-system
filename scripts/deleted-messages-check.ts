/**
 * Bulk delete log checks: message copies (bot → Redis stream → worker → MongoDB, 3 days), the deleted-messages page,
 * and its Details reply. No Discord, no Redis, no MongoDB: in-memory fakes stand in.
 */
import "./_english";
import { toSavedMessage, type CopyMessageLike } from "../apps/bot/src/features/audit-log/message-copy";
import type { CopyDoc, CopyOp, SavedMessage } from "@typings/deleted-messages";
import {
    applyCopyOps, applyEdit, applyReaction, buildDeletedPage, copyExpiry, copyId, newPageId, EDITS_MAX, PAGE_MAX_BYTES, REACTORS_MAX, COPY_TTL_MS,
} from "@constants";
import type { AuditEvent } from "@typings/audit-event";
import { createCopyProducer, COPY_STREAM } from "@queue";
import { createCorrelator } from "../apps/bot/src/features/audit-log/correlator";
import { createAttribution } from "../apps/bot/src/features/audit-log/attribution";
import { bulkDeletePart } from "../apps/bot/src/features/audit-log/map/messages";
import { deletedPageUrl, detailsReply } from "../apps/bot/src/features/audit-log/designs";
import { rememberAuditEvent, withPageAuthors } from "../apps/bot/src/features/audit-log/details-store";
import { saveAuditBatch, type DeletedPageRow } from "../apps/worker/src/processors/audit-saver";
import { applyCopyBatch, type CopyStore } from "../apps/worker/src/processors/message-copier";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-01T12:00:00.000Z");

const fakeMessage = (over: Partial<CopyMessageLike> = {}): CopyMessageLike => ({
    id: "m1",
    channelId: "c1",
    guildId: "g1",
    partial: false,
    content: "hello",
    type: 0,
    createdTimestamp: NOW - HOUR,
    editedTimestamp: null,
    author: { id: "u1", username: "sam", globalName: "Sam", bot: false, displayAvatarURL: () => "https://cdn/u1.png" },
    attachments: new Map([["a1", { id: "a1", url: "https://cdn/a.png", proxyURL: null, name: "a.png", contentType: "image/png", size: 10, width: 1, height: 1, spoiler: false, description: null }]]) as never,
    ...over,
});

/* ---------------------------------------------------------------- 3 days */
{
    check("a copy goes 3 days after the message was sent", copyExpiry(new Date(NOW - HOUR).toISOString(), NOW).getTime() === NOW - HOUR + COPY_TTL_MS);
    check("copy id layout", copyId("c1", "m1") === "c1:m1");
}

/* ---------------------------------------------------------------- mapper */
{
    const s = toSavedMessage(fakeMessage({ content: "x".repeat(5000) }));
    check("text trimmed to 4000", s.content?.length === 4000, String(s.content?.length));
    check("attachment keeps its url", s.attachments[0]?.url === "https://cdn/a.png" && s.attachments[0]?.isImage === true);
    check("author kept", s.author?.id === "u1" && s.authorId === "u1" && s.author?.displayName === "Sam");
    check("not deleted, revision 0, no edits", s.deleted === false && s.revision === 0 && s.editHistory.length === 0);
    check("created time as ISO", s.createdAt === new Date(NOW - HOUR).toISOString());
}

/* ---------------------------------------------------------------- copies: stream ops → MongoDB */
{
    // The bot's producer only appends to the stream.
    const added: unknown[][] = [];
    const prod = createCopyProducer({ xadd: async (...a: unknown[]) => { added.push(a); return "1-0"; } } as never);
    prod.append({ op: "delete", channelId: "c1", messageIds: ["m1"] });
    await prod.flush();
    check("bot sends ops down msg:copies (trimmed stream)", added.length === 1 && added[0]![0] === COPY_STREAM && added[0]![1] === "MAXLEN");

    // The worker applies them, in order, to MongoDB (an in-memory store here).
    const db = new Map<string, CopyDoc>();
    const store: CopyStore = {
        find: async (ids) => ids.map((id) => db.get(id)).filter((d): d is CopyDoc => !!d).map((d) => structuredClone(d)),
        write: async (up, del) => { for (const d of up) db.set(d._id, d); for (const id of del) db.delete(id); },
    };
    const heart = { id: null, name: "❤️", animated: false };
    const ops: CopyOp[] = [
        { op: "save", guildId: "g1", channelId: "c1", msg: toSavedMessage(fakeMessage()) },
        { op: "edit", channelId: "c1", messageId: "m1", msg: toSavedMessage(fakeMessage({ content: "hello!" })) },
        { op: "react", channelId: "c1", messageId: "m1", emoji: heart, userId: "u2", added: true },
        { op: "save", guildId: "g1", channelId: "c1", msg: toSavedMessage(fakeMessage({ id: "old", createdTimestamp: NOW - 4 * DAY })) },
        { op: "react", channelId: "c1", messageId: "nope", emoji: heart, userId: "u2", added: true },
    ];
    await applyCopyBatch(ops, store, NOW);
    const c = db.get("c1:m1");
    check("save, edit and reaction in one batch, in order", c?.msg.content === "hello!" && c.msg.editHistory[0]?.before === "hello" && c.msg.reactions?.[0]?.userIds.join() === "u2");
    check("copy expires 3 days after sending", c?.expiresAt.getTime() === NOW - HOUR + COPY_TTL_MS);
    check("a message older than 3 days is not saved", !db.has("c1:old"));
    check("a change to a message with no copy does nothing", !db.has("c1:nope"));
    await applyCopyBatch([{ op: "react", channelId: "c1", messageId: "m1", emoji: heart, userId: "u3", added: true }], store, NOW);
    check("a later batch reads the copy first", db.get("c1:m1")?.msg.reactions?.[0]?.userIds.join() === "u2,u3");
    await applyCopyBatch([{ op: "unreact", channelId: "c1", messageId: "m1", emoji: null }], store, NOW);
    check("remove all reactions", (db.get("c1:m1")?.msg.reactions ?? []).length === 0);
    await applyCopyBatch([{ op: "delete", channelId: "c1", messageIds: ["m1"] }], store, NOW);
    check("a single delete drops the copy", !db.has("c1:m1"));
    const both = applyCopyOps(new Map(), [{ op: "save", guildId: "g", channelId: "c", msg: toSavedMessage(fakeMessage({ id: "x" })) }, { op: "delete", channelId: "c", messageIds: ["x"] }], NOW);
    check("saved then deleted in one batch: only the delete", both.upserts.length === 0 && both.deletes.join() === "c:x");
}

/* ---------------------------------------------------------------- reactions */
{
    const base = toSavedMessage(fakeMessage());
    const heart = { id: null, name: "❤️", animated: false };
    let s = applyReaction(base, heart, "u2", true);
    s = applyReaction(s, heart, "u2", true);
    check("same person reacting twice counts once", s.reactions?.length === 1 && s.reactions[0]!.userIds.join() === "u2");
    s = applyReaction(s, heart, "u3", true);
    s = applyReaction(s, heart, "u2", false);
    check("removing one reaction keeps the others", s.reactions?.[0]?.userIds.join() === "u3");
    s = applyReaction(s, heart, "u3", false);
    check("last reaction removed: emoji gone", (s.reactions ?? []).length === 0);
    const custom = { id: "99", name: "pog", animated: true };
    s = applyReaction(applyReaction(base, custom, "u2", true), heart, "u2", true);
    check("custom and unicode emoji are separate", s.reactions?.length === 2);
}

/* ---------------------------------------------------------------- page id */
{
    const a = newPageId();
    check("page id shape", /^dl_[a-z2-9]{32}$/.test(a), a);
    check("page ids differ", a !== newPageId());
}

/* ---------------------------------------------------------------- the page */
{
    const mk = (id: string, author: string, at: number): SavedMessage => toSavedMessage(fakeMessage({ id, createdTimestamp: at, author: { id: author, username: author, globalName: null, bot: false } }));
    const copies = new Map([["m2", mk("m2", "u1", NOW - 2 * HOUR)]]);
    const cached = new Map([["m1", mk("m1", "u2", NOW - 3 * HOUR)], ["m2", { ...mk("m2", "u1", NOW - 2 * HOUR), content: "stale" }]]);
    const { page, authors } = buildDeletedPage({
        id: "dl_x", guild: { id: "g1", name: "Guild", iconUrl: null }, channel: { id: "c1", name: "general" },
        deletedIds: ["m1", "m2", "m3"], copies, cached, now: NOW,
    });
    check("page holds the messages it had", page.messages.length === 2);
    check("missing counted", page.missing === 1 && page.count === 3);
    check("copy wins over cache", page.messages.find((m) => m.messageId === "m2")?.content === "hello");
    check("oldest first", page.messages[0]?.messageId === "m1");
    check("users filled", Boolean(page.users.u1 && page.users.u2));
    check("authors with counts", authors.length === 2 && authors.every((a) => a.count === 1));
    check("page messages carry no author object (viewer shape)", page.messages.every((m) => !("author" in m)));
    check("page format", page.format === "robtic.deleted.v1" && page.id === "dl_x");
}

/* ---------------------------------------------------------------- the event and the saver */
{
    const mk = (id: string): SavedMessage => toSavedMessage(fakeMessage({ id, content: "y".repeat(3000) }));
    const copies = new Map(Array.from({ length: 20 }, (_, i) => [`m${i}`, mk(`m${i}`)] as const));
    const { page, authors } = buildDeletedPage({ id: "dl_big", guild: { id: "g", name: null, iconUrl: null }, channel: { id: "c1", name: "x" }, deletedIds: [...copies.keys()], copies, cached: new Map() });
    const p = bulkDeletePart("g", "c1", page, authors);
    check("bulk part: page id, count, authors in extra", p.extra.pageId === "dl_big" && p.extra.count === 20 && Array.isArray(p.extra.authors) && p.matchKey === "g:message_bulk_delete:c1");

    const out: AuditEvent[] = [];
    const c = createCorrelator({ windowMs: 3000, emit: (e) => out.push(e), now: () => NOW, schedule: () => 0, cancel: () => {} });
    c.gateway(p);
    c.flushAll();
    const e = out[0];
    check("the page survives the 8 KB extra cap", (e?.extra.page as { messages: unknown[] } | undefined)?.messages.length === 20, String((e?.extra.page as { messages?: unknown[] } | undefined)?.messages?.length));

    const ev = { ...e!, actor: { id: "mod", name: "Mod", isBot: false } };
    const pages: DeletedPageRow[] = [];
    const saved: AuditEvent[] = [];
    await saveAuditBatch([{ id: "1-0", event: ev }], { insertMany: async (docs) => { saved.push(...docs); }, savePages: async (rows) => { pages.push(...rows); } });
    check("saver moves the page to its own row", pages.length === 1 && pages[0]!._id === "dl_big" && pages[0]!.guildId === "g");
    check("page row knows who purged and when", pages[0]!.doc.by?.id === "mod" && pages[0]!.doc.at === ev.at.toISOString());
    check("page row expires with the event", pages[0]!.expiresAt.getTime() === ev.expiresAt.getTime());
    check("saved event has no page", saved.length === 1 && !("page" in saved[0]!.extra) && saved[0]!.extra.pageId === "dl_big");
    check("the stream event itself is not changed", "page" in ev.extra);
}

/* ---------------------------------------------------------------- who purged */
{
    const att = createAttribution({ windowMs: 30_000 });
    att.record({ guildId: "g", userId: "mod", userName: "Mod", command: "clear", targets: [], channelId: "c1", at: NOW });
    const bot = { id: "bot", name: "Robtic", isBot: true };
    const ev = (channelId: string): AuditEvent => ({
        _id: "x", guildId: "g", bot: "system", category: "messages", event: "message_bulk_delete", at: new Date(NOW + 1000), expiresAt: new Date(NOW + 90 * DAY),
        actor: bot, target: { type: "channel", id: channelId, name: channelId }, channelId, changes: [], reason: null, auditEntryId: "1", source: "both", extra: {},
    });
    const a = att.apply(ev("c1"), "bot");
    check("bot's purge in the command's channel → the member", a.actor?.id === "mod" && a.extra.viaBot === true);
    check("bot's purge elsewhere → unchanged", att.apply(ev("c2"), "bot").actor?.id === "bot");
    check("a channel-only run does not claim other bot actions there", att.apply({ ...ev("c1"), event: "channel_update" }, "bot").actor?.id === "bot");
}

/* ---------------------------------------------------------------- Details */
{
    const e: AuditEvent = {
        _id: "g:1:message_bulk_delete", guildId: "g", bot: "system", category: "messages", event: "message_bulk_delete", at: new Date(NOW), expiresAt: new Date(NOW + 90 * DAY),
        actor: { id: "mod", name: "Mod", isBot: false }, target: { type: "channel", id: "c1", name: "general" }, channelId: "c1", changes: [], reason: null, auditEntryId: "1", source: "both",
        extra: {
            count: 3, missing: 1, pageId: "dl_abc", authors: [{ id: "u1", name: "Sam", count: 2 }],
            page: { messages: [{ content: "SECRET TEXT" }] },
            messages: [{ authorId: "u1", content: "SECRET TEXT" }],
        },
    };
    const r = detailsReply(e);
    const json = JSON.stringify(r);
    check("Details shows no message text", !json.includes("SECRET TEXT"));
    check("Details lists who lost messages", json.includes("<@u1> — 2"));
    check("Details says who purged", json.includes("<@mod>"));
    check("Details counts what was not saved", /Not saved: 1/.test(json));
    const btn = (r.components as { components: { url?: string; label?: string }[] }[] | undefined)?.[0]?.components[0];
    check("Open messages link button", btn?.url === deletedPageUrl("dl_abc") && btn?.label === "Open messages" && deletedPageUrl("dl_abc").endsWith("/discord/deleted/dl_abc"));
    check("old events (no page) have no button", !detailsReply({ ...e, extra: { count: 2 } }).components?.length);

    let stored = "";
    await rememberAuditEvent({ set: async (_k: string, v: string) => { stored = v; return "OK"; } } as never, e);
    check("the Details copy in Redis holds no page", stored.length > 0 && !stored.includes("SECRET TEXT") && stored.includes("dl_abc"));
}

/* ---------------------------------------------------------------- review fixes */
{
    // C1: nothing grows without limit; a page always fits; a page that fails to save never blocks the events.
    const base = toSavedMessage(fakeMessage());
    let r = base;
    for (let i = 0; i < REACTORS_MAX + 5; i++) r = applyReaction(r, { id: null, name: "🔥", animated: false }, `u${i}`, true);
    check("reactors per emoji are capped", r.reactions?.[0]?.userIds.length === REACTORS_MAX, String(r.reactions?.[0]?.userIds.length));

    let e = base;
    for (let i = 0; i < EDITS_MAX + 7; i++) e = applyEdit(e, { ...toSavedMessage(fakeMessage({ content: `v${i}` })), editedAt: null });
    check("edit history keeps only the last edits", e.editHistory.length === EDITS_MAX && e.editHistory.at(-1)?.after === `v${EDITS_MAX + 6}` && e.revision === EDITS_MAX + 7);
    const same = applyEdit(base, { ...toSavedMessage(fakeMessage()), embeds: [{ type: "rich", title: "t", url: null, hasImage: false, hasThumbnail: false, fieldCount: 0 }] });
    check("an embed loading is not an edit", same.revision === 0 && same.editHistory.length === 0 && same.embeds.length === 1);

    const fat = (id: string): SavedMessage => ({
        ...toSavedMessage(fakeMessage({ id, content: "z".repeat(4000) })),
        editHistory: Array.from({ length: 10 }, () => ({ at: null, before: "b".repeat(4000), after: "a".repeat(4000) })),
        reactions: Array.from({ length: 20 }, (_, k) => ({ emoji: { id: String(k), name: `e${k}`, animated: false }, userIds: Array.from({ length: 100 }, (_, j) => `1${String(j).padStart(17, "0")}`) })),
    });
    const many = new Map(Array.from({ length: 100 }, (_, i) => [`m${i}`, fat(`m${i}`)] as const));
    const big = buildDeletedPage({ id: "dl_big", guild: { id: "g", name: null, iconUrl: null }, channel: { id: "c1", name: "x" }, deletedIds: [...many.keys()], copies: many, cached: new Map() });
    const bytes = new TextEncoder().encode(JSON.stringify(big.page)).length;
    check("a huge page is trimmed to fit", bytes <= PAGE_MAX_BYTES && big.page.truncated === true, String(bytes));
    check("a trimmed page keeps every message", big.page.messages.length === 100 && big.authors[0]?.count === 100);

    const ev2: AuditEvent = {
        _id: "g:9", guildId: "g", bot: "system", category: "messages", event: "message_bulk_delete", at: new Date(NOW), expiresAt: new Date(NOW + 90 * DAY),
        actor: null, target: null, channelId: "c1", changes: [], reason: null, auditEntryId: null, source: "gateway", extra: { pageId: "dl_q", page: { id: "dl_q", messages: [] } },
    };
    const other: AuditEvent = { ...ev2, _id: "g:10", event: "channel_delete", extra: {} };
    const kept: AuditEvent[] = [];
    const acked = await saveAuditBatch([{ id: "1-0", event: ev2 }, { id: "2-0", event: other }], {
        insertMany: async (docs) => { kept.push(...docs); },
        savePages: async () => { throw Object.assign(new Error("BSONObj size too large"), { code: 10334 }); },
    });
    check("a page that can't be saved doesn't block the batch", acked.length === 2 && kept.length === 2 && !("page" in kept[0]!.extra));

    // I1: only a purge command claims a bot purge in its channel.
    const att = createAttribution({ windowMs: 30_000 });
    const bot = { id: "bot", name: "Robtic", isBot: true };
    const purge = (): AuditEvent => ({ ...ev2, actor: bot, extra: {}, at: new Date(NOW + 1500) });
    att.record({ guildId: "g", userId: "mod", userName: "Mod", command: "clear", targets: [], channelId: "c1", at: NOW });
    att.record({ guildId: "g", userId: "kid", userName: "Kid", command: "rank", targets: [], channelId: "c1", at: NOW + 1000 });
    check("another command in the channel doesn't take the purge", att.apply(purge(), "bot").actor?.id === "mod");


    // I4: Logging off → counts only, no page.
    const noPage = bulkDeletePart("g", "c1", null, [], 5);
    check("Logging off: no page, just the count", !("page" in noPage.extra) && !("pageId" in noPage.extra) && noPage.extra.count === 5);

    // I5: the ids of messages that weren't saved.
    const { page: pg } = buildDeletedPage({ id: "dl_m", guild: { id: "g", name: null, iconUrl: null }, channel: { id: "c1", name: "x" }, deletedIds: ["a", "b"], copies: new Map(), cached: new Map() });
    check("missing ids kept", pg.missingIds?.join() === "a,b" && pg.missing === 2);
}

/* ---------------------------------------------------------------- the worker fills the page from the copies */
{
    const mk = (id: string, author: string, content: string): SavedMessage => toSavedMessage(fakeMessage({ id, content, author: { id: author, username: author, globalName: null, bot: false } }));
    // The bot had only m1 in memory; m2 is only in the copies; m3 nowhere.
    const { page, authors } = buildDeletedPage({ id: "dl_w", guild: { id: "g", name: null, iconUrl: null }, channel: { id: "c1", name: "x" }, deletedIds: ["m1", "m2", "m3"], copies: new Map(), cached: new Map([["m1", mk("m1", "u1", "cached")]]), count: 4 });
    const ev: AuditEvent = {
        _id: "g:w", guildId: "g", bot: "system", category: "messages", event: "message_bulk_delete", at: new Date(NOW), expiresAt: new Date(NOW + 90 * DAY),
        actor: { id: "mod", name: "Mod", isBot: false }, target: null, channelId: "c1", changes: [], reason: null, auditEntryId: null, source: "both",
        extra: bulkDeletePart("g", "c1", { ...page, ids: ["m1", "m2", "m3"] }, authors, 4).extra,
    };
    const copiesDb = new Map<string, CopyDoc>([
        ["c1:m1", { _id: "c1:m1", guildId: "g", channelId: "c1", expiresAt: new Date(NOW + DAY), msg: mk("m1", "u1", "edited later") }],
        ["c1:m2", { _id: "c1:m2", guildId: "g", channelId: "c1", expiresAt: new Date(NOW + DAY), msg: mk("m2", "u2", "from db") }],
    ]);
    const pages: DeletedPageRow[] = [];
    const events: AuditEvent[] = [];
    const remembered: { id: string; a: unknown }[] = [];
    const removed: string[] = [];
    await saveAuditBatch([{ id: "1-0", event: ev }], {
        insertMany: async (d) => { events.push(...d); },
        savePages: async (r) => { pages.push(...r); },
        copies: { find: async (ids) => ids.map((i) => copiesDb.get(i)).filter((d): d is CopyDoc => !!d), remove: async (ids) => { removed.push(...ids); } },
        rememberAuthors: async (id, a) => { remembered.push({ id, a }); },
    });
    const doc = pages[0]?.doc;
    check("worker page has the copies' messages", doc?.messages.length === 2 && doc.messages.some((m) => m.content === "from db"));
    check("copy wins over the bot's cache", doc?.messages.find((m) => m.messageId === "m1")?.content === "edited later");
    check("missing and count right", doc?.missing === 1 && doc.count === 4 && doc.missingIds?.join() === "m3");
    check("the internal id list is not saved", !!doc && !("ids" in doc));
    check("saved event has the full author list", (events[0]?.extra.authors as { id: string }[] | undefined)?.length === 2 && events[0]?.extra.missing === 1);
    check("Details learns the authors", remembered[0]?.id === "dl_w" && ((remembered[0]?.a as { authors: unknown[] }).authors.length === 2));
    check("deleted messages' copies removed once saved", removed.sort().join() === "c1:m1,c1:m2,c1:m3");

    const redis = { get: async (k: string) => (k === "audit:pa:dl_w" ? JSON.stringify({ authors: [{ id: "u9", name: "N", count: 7 }], missing: 0 }) : null) };
    const merged = await withPageAuthors(redis as never, { ...ev, extra: { pageId: "dl_w", authors: [], count: 4 } });
    check("Details shows the worker's authors", (merged.extra.authors as { id: string }[])[0]?.id === "u9" && merged.extra.missing === 0);
}

/* ---------------------------------------------------------------- leftovers */
{
    const hidden = toSavedMessage(fakeMessage({ content: "", attachments: new Map() as never }));
    check("withheld text is marked not available", hidden.content === null && hidden.incompleteFields.includes("content"));
    const fileOnly = toSavedMessage(fakeMessage({ content: "" }));
    check("a file-only message is not marked", fileOnly.content === "" && !fileOnly.incompleteFields.includes("content"));
    const { createBurstMerger } = await import("../apps/bot/src/features/audit-log/burst");
    const merger = createBurstMerger({ limit: 1, windowMs: 5000, sendSummary: () => {}, schedule: () => {} });
    const purge = { event: "message_bulk_delete" } as AuditEvent;
    check("purges are never merged into a summary", [1, 2, 3].every(() => merger.push("log", purge)));
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
