/**
 * Bulk delete log checks: message copies in Redis (3 days), the deleted-messages page, and its Details reply.
 * No Discord, no Redis, no MongoDB: an in-memory fake stands in.
 */
import "./_english";
import {
    applyReaction, buildDeletedPage, copyKey, newPageId, readCopies, saveCopy, toSavedMessage, ttlFor, updateCopy, type CopyMessageLike,
} from "../apps/bot/src/features/audit-log/message-copy";
import type { SavedMessage } from "@typings/deleted-messages";
import { applyEdit, PAGE_MAX_BYTES, REACTORS_MAX, EDITS_MAX, BULK_REDIS_TIMEOUT_MS } from "../apps/bot/src/features/audit-log/message-copy";
import { AUDIT_CORRELATION_WINDOW_MS } from "../apps/bot/src/features/audit-log";
import type { AuditEvent } from "@typings/audit-event";
import { auditExpiry } from "@constants";
import { createCorrelator } from "../apps/bot/src/features/audit-log/correlator";
import { createAttribution } from "../apps/bot/src/features/audit-log/attribution";
import { bulkDeletePart } from "../apps/bot/src/features/audit-log/map/messages";
import { deletedPageUrl, detailsReply } from "../apps/bot/src/features/audit-log/designs";
import { rememberAuditEvent } from "../apps/bot/src/features/audit-log/details-store";
import { saveAuditBatch, type DeletedPageRow } from "../apps/worker/src/processors/audit-saver";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-01T12:00:00.000Z");

/** A fake Redis: SET with EX / KEEPTTL, GET, MGET, DEL. */
function fakeRedis() {
    const data = new Map<string, { v: string; ttl: number | null }>();
    return {
        data,
        async set(key: string, value: string, ...args: (string | number)[]) {
            const ex = args.indexOf("EX");
            const keep = args.includes("KEEPTTL");
            const prev = data.get(key);
            data.set(key, { v: value, ttl: ex >= 0 ? Number(args[ex + 1]) : keep ? prev?.ttl ?? null : null });
            return "OK";
        },
        async get(key: string) { return data.get(key)?.v ?? null; },
        async mget(...keys: (string | string[])[]) { return keys.flat().map((k) => data.get(k)?.v ?? null); },
        async del(...keys: (string | string[])[]) { let n = 0; for (const k of keys.flat()) if (data.delete(k)) n++; return n; },
    };
}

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
    check("ttl: an hour-old message has 3 days minus an hour left", ttlFor(NOW - HOUR, NOW) === 259_200 - 3_600, String(ttlFor(NOW - HOUR, NOW)));
    check("ttl: a 4-day-old message has none", ttlFor(NOW - 4 * DAY, NOW) === 0);
    check("key layout", copyKey("c1", "m1") === "msg:c:c1:m1");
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

/* ---------------------------------------------------------------- store */
{
    const r = fakeRedis();
    await saveCopy(r as never, toSavedMessage(fakeMessage()), "c1", NOW);
    const got = await readCopies(r as never, "c1", ["m1", "m2"]);
    check("saved copy reads back", got.get("m1")?.content === "hello" && !got.has("m2"));
    check("saved with 3-day expiry from creation", r.data.get("msg:c:c1:m1")?.ttl === 259_200 - 3_600);

    await saveCopy(r as never, toSavedMessage(fakeMessage({ id: "old", createdTimestamp: NOW - 4 * DAY })), "c1", NOW);
    check("a message older than 3 days is not saved", !r.data.has("msg:c:c1:old"));

    await updateCopy(r as never, "c1", "m1", (s) => ({ ...s, content: "hello!", revision: s.revision + 1, editHistory: [...s.editHistory, { at: null, before: s.content, after: "hello!" }] }));
    const edited = (await readCopies(r as never, "c1", ["m1"])).get("m1");
    check("update changes the copy", edited?.content === "hello!" && edited?.editHistory[0]?.before === "hello");
    check("update keeps the expiry", r.data.get("msg:c:c1:m1")?.ttl === 259_200 - 3_600);
    await updateCopy(r as never, "c1", "nope", (s) => s);
    check("update of a missing copy does nothing", !r.data.has("msg:c:c1:nope"));

    const bad = fakeRedis();
    bad.data.set("msg:c:c1:m9", { v: "{not json", ttl: 1 });
    check("a broken copy is skipped", (await readCopies(bad as never, "c1", ["m9"])).size === 0);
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
    void auditExpiry;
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

    // I2: Redis gets less time than the correlation window.
    check("Redis read times out well inside the correlation window", BULK_REDIS_TIMEOUT_MS * 2 <= AUDIT_CORRELATION_WINDOW_MS);

    // I4: Logging off → counts only, no page.
    const noPage = bulkDeletePart("g", "c1", null, [], 5);
    check("Logging off: no page, just the count", !("page" in noPage.extra) && !("pageId" in noPage.extra) && noPage.extra.count === 5);

    // I5: the ids of messages that weren't saved.
    const { page: pg } = buildDeletedPage({ id: "dl_m", guild: { id: "g", name: null, iconUrl: null }, channel: { id: "c1", name: "x" }, deletedIds: ["a", "b"], copies: new Map(), cached: new Map() });
    check("missing ids kept", pg.missingIds?.join() === "a,b" && pg.missing === 2);
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
