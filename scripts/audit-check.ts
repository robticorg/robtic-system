/**
 * Audit log checks — no Discord, no Redis, no MongoDB: fakes stand in for each.
 */
import "./_english";
import { AUDIT_CATEGORIES, AUDIT_EVENTS, auditEventId, auditExpiry, capExtra } from "@constants";
import type { AuditEvent } from "@typings/audit-event";
import { AUDIT_STREAM, ackAudit, createAuditProducer, ensureAuditGroups, readAuditBatch, type StreamClient } from "@queue";
import { createCorrelator, type AuditPart } from "../apps/bot/src/features/audit-log/correlator";
import { AuditLogEvent, PermissionFlagsBits } from "discord.js";
import { diffFields, permissionDiff } from "../apps/bot/src/features/audit-log/diff";
import { AUDIT_ACTIONS, fromAuditEntry } from "../apps/bot/src/features/audit-log/map/audit-entry";
import { memberUpdateParts } from "../apps/bot/src/features/audit-log/map/members";
import { messageDeletePart } from "../apps/bot/src/features/audit-log/map/messages";
import { saveAuditBatch } from "../apps/worker/src/processors/audit-saver";
import type { AuditLogSettingsDoc } from "@database/models/AuditLogSettings";
import type { AnnounceDesign } from "../apps/bot/src/utils/announce-design";
import { resolveDestination } from "../apps/bot/src/features/audit-log/destination";
import { auditPlaceholders, defaultAuditDesign, renderAuditMessage } from "../apps/bot/src/features/audit-log/designs";
import { createBurstMerger } from "../apps/bot/src/features/audit-log/burst";
import { handleAuditEvent } from "../apps/bot/src/features/audit-log/poster";
import { migrateAuditChannels } from "../apps/bot/src/features/audit-log/migrate";
import { securityEventFor } from "../apps/bot/src/features/audit-log/security-bridge";
import { channelTypeName, summarize } from "../apps/bot/src/features/audit-log/summary";
import { isUsableLogChannel, runGrouped } from "../apps/bot/src/features/audit-log/poster";
import { connectWithRetry } from "../apps/worker/src/processors/audit-saver";
import { collectGateway } from "../apps/bot/src/features/audit-log";
import { commandTargets, createAttribution, textTargets } from "../apps/bot/src/features/audit-log/attribution";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

const DAY = 86_400_000;
const T0 = new Date("2026-11-30T12:00:00.000Z");

/* ---------------------------------------------------------------- catalogue, ids, expiry */
{
    check("catalogue has 98 events", AUDIT_EVENTS.length === 98, String(AUDIT_EVENTS.length));
    check("15 categories in page order", AUDIT_CATEGORIES.join(",") === "channels,threads,roles,members,moderation,messages,voice,invites,server,expressions,events,automod,tempvoice,other,robtic");
    check("temp voice has its 8 events", AUDIT_EVENTS.filter((e) => e.category === "tempvoice").map((e) => e.key).join(",") === "tempvoice_open,tempvoice_close,tempvoice_rename,tempvoice_privacy,tempvoice_claim,tempvoice_transfer,tempvoice_block,tempvoice_kick");
    check("role given/removed are in Roles; boosts, tag, screening in Other", ["member_role_add", "member_role_remove"].every((k) => AUDIT_EVENTS.find((e) => e.key === k)?.category === "roles") && ["member_screening_pass", "member_boost_start", "member_boost_end", "member_tag_add", "member_tag_remove"].every((k) => AUDIT_EVENTS.find((e) => e.key === k)?.category === "other"));
    check("every event is in a known category", AUDIT_EVENTS.every((e) => (AUDIT_CATEGORIES as readonly string[]).includes(e.category)));
    check("event keys are unique", new Set(AUDIT_EVENTS.map((e) => e.key)).size === AUDIT_EVENTS.length);
    check("robtic has no stream events", !AUDIT_EVENTS.some((e) => e.category === "robtic"));
    check("every event has an Arabic name", AUDIT_EVENTS.every((e) => e.name && e.nameAr));

    check("channels kept 30 days", auditExpiry("channels", T0).getTime() - T0.getTime() === 30 * DAY);
    check("messages kept 90 days", auditExpiry("messages", T0).getTime() - T0.getTime() === 90 * DAY);

    check("id from audit entry", auditEventId({ guildId: "g", event: "channel_delete", auditEntryId: "9", target: { type: "channel", id: "c1", name: "x" }, at: T0 }) === "g:9:channel_delete");
    check("id without audit entry", auditEventId({ guildId: "g", event: "channel_delete", auditEntryId: null, target: { type: "channel", id: "c1", name: "x" }, at: T0 }) === `g:channel_delete:c1:${T0.getTime()}`);
    check("id without target", auditEventId({ guildId: "g", event: "guild_update", auditEntryId: null, target: null, at: T0 }) === `g:guild_update:-:${T0.getTime()}`);

    const capped = capExtra({ content: "x".repeat(20_000), small: 1 });
    const size = new TextEncoder().encode(JSON.stringify(capped)).length;
    check("extra capped to 8 KB", size <= 8192, String(size));
    check("capped extra keeps the content key", typeof capped.content === "string" && (capped.content as string).length > 0);
    check("small extra untouched", JSON.stringify(capExtra({ a: "b" })) === JSON.stringify({ a: "b" }));
    const many = capExtra({ messages: Array.from({ length: 200 }, (_, i) => ({ id: String(i), content: "y".repeat(200) })) });
    check("big arrays also fit", new TextEncoder().encode(JSON.stringify(many)).length <= 8192);
}

/* ---------------------------------------------------------------- Redis stream */
function sampleEvent(over: Partial<AuditEvent> = {}): AuditEvent {
    return {
        _id: "g:1", guildId: "g", bot: "system", category: "channels", event: "channel_delete", at: T0, expiresAt: auditExpiry("channels", T0),
        actor: null, target: { type: "channel", id: "c1", name: "general" }, channelId: null, changes: [], reason: null, auditEntryId: "1",
        source: "audit", extra: {}, ...over,
    };
}

/** An in-memory Redis stream with consumer groups: enough of XADD / XGROUP / XREADGROUP / XACK / XAUTOCLAIM. */
function fakeStream() {
    const entries: { id: string; fields: string[] }[] = [];
    const groups = new Map<string, { last: number; pending: Map<string, number> }>();
    let seq = 0;
    let down = false;
    const guard = () => { if (down) throw new Error("ECONNREFUSED"); };
    const num = (id: string) => Number(id.split("-")[0]);
    const client: StreamClient = {
        async xadd(...args) { guard(); const star = args.indexOf("*"); const id = `${++seq}-0`; entries.push({ id, fields: args.slice(star + 1).map(String) }); return id; },
        async xgroup(...args) { guard(); const group = String(args[2]); if (groups.has(group)) throw new Error("BUSYGROUP Consumer Group name already exists"); groups.set(group, { last: 0, pending: new Map() }); return "OK"; },
        async xreadgroup(...args) {
            guard();
            const g = groups.get(String(args[1]))!;
            const count = Number(args[args.indexOf("COUNT") + 1]);
            const fresh = entries.filter((e) => num(e.id) > g.last).slice(0, count);
            if (!fresh.length) return null;
            for (const e of fresh) g.pending.set(e.id, 0);
            g.last = num(fresh.at(-1)!.id);
            return [[AUDIT_STREAM, fresh.map((e) => [e.id, e.fields])]];
        },
        async xack(...args) { guard(); const g = groups.get(String(args[1]))!; let n = 0; for (const id of args.slice(2)) if (g.pending.delete(String(id))) n++; return n; },
        async xautoclaim(...args) {
            guard();
            const g = groups.get(String(args[1]))!;
            const stale = [...g.pending.entries()].filter(([, idle]) => idle >= 60_000).map(([id]) => entries.find((e) => e.id === id)!);
            for (const e of stale) g.pending.set(e.id, 0);
            return ["0-0", stale.map((e) => [e.id, e.fields]), []];
        },
    };
    const age = (group: string, ms: number) => { const p = groups.get(group)!.pending; for (const k of p.keys()) p.set(k, ms); };
    return { client, entries, groups, setDown: (v: boolean) => { down = v; }, age };
}

{
    const f = fakeStream();
    const producer = createAuditProducer(f.client, { retryMs: 0 });
    producer.append(sampleEvent({ _id: "g:1" }));
    producer.append(sampleEvent({ _id: "g:2" }));
    producer.append(sampleEvent({ _id: "g:3" }));
    await producer.flush();
    check("append writes to the stream", f.entries.length === 3, String(f.entries.length));
    check("payload is under field data", f.entries[0]!.fields[0] === "data" && JSON.parse(f.entries[0]!.fields[1]!)._id === "g:1");

    f.setDown(true);
    producer.append(sampleEvent({ _id: "g:4" }));
    producer.append(sampleEvent({ _id: "g:5" }));
    await producer.flush();
    check("Redis down: events kept in memory", producer.buffered() === 2, String(producer.buffered()));
    f.setDown(false);
    await producer.flush();
    check("Redis back: buffer drained in order", producer.buffered() === 0 && JSON.parse(f.entries[4]!.fields[1]!)._id === "g:5");

    const g = fakeStream();
    let drops = 0;
    const p2 = createAuditProducer(g.client, { retryMs: 0, maxBuffer: 10_000, onDrop: () => { drops++; } });
    g.setDown(true);
    for (let i = 0; i < 10_001; i++) p2.append(sampleEvent({ _id: `g:${i}` }));
    await p2.flush();
    check("buffer capped at 10 000", p2.buffered() === 10_000, String(p2.buffered()));
    check("drop reported once per outage", drops === 1, String(drops));
    p2.stop();

    await ensureAuditGroups(f.client);
    let twice = true;
    try { await ensureAuditGroups(f.client); } catch { twice = false; }
    check("creating groups twice is fine", twice);

    const batch = await readAuditBatch(f.client, "saver", "w1", 200, 10);
    check("group reads every event", batch.length === 5, String(batch.length));
    check("dates come back as Dates", batch[0]!.event.at instanceof Date && batch[0]!.event.expiresAt instanceof Date);
    const again = await readAuditBatch(f.client, "saver", "w1", 200, 10);
    check("nothing new on second read", again.length === 0);
    f.age("saver", 61_000);
    const reclaimed = await readAuditBatch(f.client, "saver", "w2", 200, 10);
    check("stuck events are reclaimed", reclaimed.length === 5, String(reclaimed.length));
    await ackAudit(f.client, "saver", reclaimed.map((r) => r.id));
    check("ack clears pending", f.groups.get("saver")!.pending.size === 0);
    const other = await readAuditBatch(f.client, "poster", "b1", 200, 10);
    check("each group gets its own copy", other.length === 5);
    producer.stop();
}

/* ---------------------------------------------------------------- correlator */
{
    let now = T0.getTime();
    const timers: { at: number; fn: () => void; dead: boolean }[] = [];
    const schedule = (fn: () => void, ms: number) => { const t = { at: now + ms, fn, dead: false }; timers.push(t); return t; };
    const cancel = (t: unknown) => { (t as { dead: boolean }).dead = true; };
    const advance = (ms: number) => { now += ms; for (const t of timers) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); } };
    const out: AuditEvent[] = [];
    const c = createCorrelator({ windowMs: 3000, emit: (e) => out.push(e), now: () => now, schedule, cancel });

    const base = (over: Partial<AuditPart>): AuditPart => ({
        guildId: "g", event: "channel_delete", at: new Date(now), actor: null, target: { type: "channel", id: "c1", name: "general" },
        channelId: null, changes: [], reason: null, auditEntryId: null, extra: {}, matchKey: "g:channel_delete:c1", ...over,
    });
    const actor = { id: "u1", name: "mod", isBot: false };

    c.gateway(base({ changes: [{ key: "name", before: "general", after: null }] }));
    advance(500);
    c.audit(base({ actor, reason: "cleanup", auditEntryId: "77" }));
    check("gateway then audit → one event", out.length === 1, String(out.length));
    check("merged: actor from audit, changes from gateway", out[0]?.actor?.id === "u1" && out[0]?.changes.length === 1 && out[0]?.source === "both");
    check("merged: id from the audit entry", out[0]?._id === "g:77:channel_delete" && out[0]?.category === "channels" && out[0]?.reason === "cleanup");
    check("merged: expiry set", out[0]!.expiresAt.getTime() - out[0]!.at.getTime() === 30 * DAY);

    out.length = 0;
    c.audit(base({ actor, auditEntryId: "78", target: { type: "channel", id: "c2", name: "x" }, matchKey: "g:channel_delete:c2" }));
    advance(100);
    c.gateway(base({ target: { type: "channel", id: "c2", name: "x" }, matchKey: "g:channel_delete:c2" }));
    check("audit then gateway → one event", out.length === 1 && out[0]?.source === "both" && out[0]?.actor?.id === "u1");

    out.length = 0;
    c.gateway(base({ target: { type: "channel", id: "c3", name: "y" }, matchKey: "g:channel_delete:c3" }));
    advance(2999);
    check("gateway alone waits for the window", out.length === 0);
    advance(1);
    check("gateway alone → emitted after 3 s without actor", out.length === 1 && out[0]?.actor === null && out[0]?.source === "gateway");

    out.length = 0;
    c.gateway(base({ event: "member_join", target: { type: "member", id: "m1", name: "n" }, matchKey: "g:member_join:m1" }));
    check("gateway-only event (member_join) emits at once", out.length === 1 && out[0]?.category === "members");

    out.length = 0;
    c.audit(base({ event: "member_prune", actor, auditEntryId: "79", target: null, matchKey: "g:member_prune:-" }));
    check("audit-only event (member_prune) emits at once", out.length === 1 && out[0]?.source === "audit");

    out.length = 0;
    c.gateway(base({ target: { type: "channel", id: "c4", name: "a" }, matchKey: "g:channel_delete:c4" }));
    c.gateway(base({ target: { type: "channel", id: "c5", name: "b" }, matchKey: "g:channel_delete:c5" }));
    advance(3000);
    check("different targets stay separate", out.length === 2);

    out.length = 0;
    c.gateway(base({ target: { type: "channel", id: "c6", name: "a" }, matchKey: "g:channel_delete:c6" }));
    c.flushAll();
    check("flushAll emits what is waiting", out.length === 1);

    out.length = 0;
    c.gateway(base({ event: "not_a_real_event", matchKey: "g:x" }));
    check("unknown events are ignored", out.length === 0);
}

/* ---------------------------------------------------------------- mappers */
{
    check("diffFields keeps only what changed", JSON.stringify(diffFields({ name: "a", topic: "x" }, { name: "b", topic: "x" }, ["name", "topic"])) === JSON.stringify([{ key: "name", before: "a", after: "b" }]));
    const F = PermissionFlagsBits;
    const pd = permissionDiff(F.ManageChannels | F.BanMembers, F.ManageChannels | F.KickMembers);
    check("permissionDiff names added and removed", pd.added.join() === "KickMembers" && pd.removed.join() === "BanMembers", JSON.stringify(pd));

    const guild = { id: "g", name: "Guild" } as never;
    const executor = { id: "u", username: "mod", bot: false };
    const entry = (action: number, over: Record<string, unknown> = {}) => ({
        id: "9", action, executorId: "u", executor, targetId: "c1", target: { id: "c1", name: "general" }, reason: "r", changes: [], extra: null,
        createdAt: T0, createdTimestamp: T0.getTime(), ...over,
    }) as never;

    const del = fromAuditEntry(entry(AuditLogEvent.ChannelDelete), guild);
    check("audit entry → channel_delete", del.length === 1 && del[0]!.event === "channel_delete" && del[0]!.actor?.id === "u" && del[0]!.reason === "r" && del[0]!.auditEntryId === "9");
    check("audit entry matchKey pairs with the gateway", del[0]?.matchKey === "g:channel_delete:c1");

    const covered = new Set<string>();
    for (const action of Object.keys(AUDIT_ACTIONS).map(Number)) {
        const changes = action === AuditLogEvent.MemberUpdate
            ? [{ key: "nick", old: "a", new: "b" }, { key: "communication_disabled_until", old: null, new: "2030-01-01" }, { key: "communication_disabled_until", old: "2030-01-01", new: null }, { key: "mute", old: false, new: true }, { key: "deaf", old: false, new: true }]
            : action === AuditLogEvent.MemberRoleUpdate ? [{ key: "$add", new: [{ id: "r1", name: "R" }] }, { key: "$remove", new: [{ id: "r2", name: "S" }] }]
            : action === AuditLogEvent.InviteCreate || action === AuditLogEvent.InviteDelete ? [{ key: "code", old: "abc", new: "abc" }] : [];
        for (const p of fromAuditEntry(entry(action, { changes }), guild)) covered.add(p.event);
    }
    const needed = AUDIT_EVENTS.filter((e) => e.source !== "G").map((e) => e.key);
    const missing = needed.filter((k) => !covered.has(k));
    check("every audit-log event key has an action", missing.length === 0, missing.join(","));
    check("unknown action → nothing", fromAuditEntry(entry(9999), guild).length === 0);
    const roles = fromAuditEntry(entry(AuditLogEvent.MemberRoleUpdate, { changes: [{ key: "$add", new: [{ id: "r1", name: "R" }] }] }), guild);
    check("role update with only $add → one member_role_add", roles.length === 1 && roles[0]!.event === "member_role_add");
    const md = fromAuditEntry(entry(AuditLogEvent.MessageDelete, { targetId: "author1", target: { id: "author1", username: "a" }, extra: { channel: { id: "ch1" }, count: 1 } }), guild);
    check("message delete pairs on channel + author", md[0]?.matchKey === "g:message_delete:ch1:author1" && md[0]?.channelId === "ch1");

    const role = (id: string) => [id, { id, name: id }] as const;
    const member = (over: Record<string, unknown>) => ({
        id: "m1", guild, nickname: null, avatar: null, pending: false, premiumSinceTimestamp: null, communicationDisabledUntilTimestamp: null,
        roles: { cache: new Map([role("r0")]) }, user: { id: "m1", username: "mem", bot: false, primaryGuild: null }, ...over,
    }) as never;
    const parts = memberUpdateParts(member({}), member({ nickname: "new", roles: { cache: new Map([role("r0"), role("r1")]) } }));
    check("member update splits nickname and role add", parts.map((p) => p.event).sort().join() === "member_nickname,member_role_add", parts.map((p) => p.event).join());
    check("role add pairs with its audit entry", parts.find((p) => p.event === "member_role_add")?.matchKey === "g:member_role_add:m1");
    const boost = memberUpdateParts(member({}), member({ premiumSinceTimestamp: T0.getTime() }));
    check("boost start detected", boost.length === 1 && boost[0]!.event === "member_boost_start");
    const tag = memberUpdateParts(member({}), member({ user: { id: "m1", username: "mem", bot: false, primaryGuild: { identityGuildId: "g", identityEnabled: true, tag: "RBT" } } }));
    check("server tag added detected", tag.length === 1 && tag[0]!.event === "member_tag_add");

    const partialDelete = messageDeletePart({ id: "msg1", guildId: "g", channelId: "ch1", partial: true, content: null, author: null, attachments: null } as never);
    check("partial message delete → content not available", partialDelete !== null && partialDelete.extra.content === null);
    const fullDelete = messageDeletePart({ id: "msg1", guildId: "g", channelId: "ch1", partial: false, content: "hello", author: { id: "author1", username: "a", bot: false }, attachments: new Map() } as never);
    check("message delete keeps text and author", fullDelete?.extra.content === "hello" && fullDelete?.matchKey === "g:message_delete:ch1:author1" && fullDelete?.actor === null);
    const botDelete = messageDeletePart({ id: "m", guildId: null, channelId: "c", partial: false, content: "x", author: null, attachments: null } as never);
    check("DM delete ignored", botDelete === null);
}

/* ---------------------------------------------------------------- saver */
{
    const batch = [1, 2, 3].map((i) => ({ id: `${i}-0`, event: sampleEvent({ _id: `g:${i}` }) }));
    const saved: AuditEvent[][] = [];
    const ok = await saveAuditBatch(batch, { insertMany: async (docs) => { saved.push(docs); } });
    check("saver acks every saved event", ok.join() === "1-0,2-0,3-0" && saved[0]?.length === 3);

    const dup = Object.assign(new Error("E11000 duplicate key"), { name: "MongoBulkWriteError", code: 11000, writeErrors: [{ code: 11000 }, { code: 11000 }] });
    const okDup = await saveAuditBatch(batch, { insertMany: async () => { throw dup; } });
    check("already-saved events still ack (redelivery is harmless)", okDup.length === 3);

    let threw = false;
    try {
        await saveAuditBatch(batch, { insertMany: async () => { throw Object.assign(new Error("connection reset"), { name: "MongoNetworkError" }); } });
    } catch { threw = true; }
    check("database down: nothing acked, error rises for backoff", threw);

    const mixed = Object.assign(new Error("bulk"), { name: "MongoBulkWriteError", code: 11000, writeErrors: [{ code: 11000 }, { code: 121 }] });
    let threwMixed = false;
    try { await saveAuditBatch(batch, { insertMany: async () => { throw mixed; } }); } catch { threwMixed = true; }
    check("a non-duplicate write error is not swallowed", threwMixed);
    check("empty batch is a no-op", (await saveAuditBatch([], { insertMany: async () => { throw new Error("should not be called"); } })).length === 0);
}

/* ---------------------------------------------------------------- settings, designs, poster */
{
    const ev = sampleEvent({ event: "channel_update", category: "channels", changes: [{ key: "name", before: "general", after: "chat" }] });
    const settings = (over: Partial<AuditLogSettingsDoc> = {}): AuditLogSettingsDoc => ({ guildId: "g", categories: {}, events: {}, broken: {}, ...over });
    const embedDesign: AnnounceDesign = { format: "embed", embed: { title: "custom {event}" } };
    const catDesign: AnnounceDesign = { format: "embed", embed: { title: "cat {event}" } };

    check("Logs off → not posted", resolveDestination(settings({ categories: { channels: { channelId: "L", design: null } } }), false, ev) === null);
    check("no channel anywhere → not posted", resolveDestination(settings(), true, ev) === null);
    check("category channel used by default", resolveDestination(settings({ categories: { channels: { channelId: "L", design: null } } }), true, ev)?.channelId === "L");
    check("event channel wins over category", resolveDestination(settings({ categories: { channels: { channelId: "L", design: null } }, events: { channel_update: { enabled: true, channelId: "E", design: null } } }), true, ev)?.channelId === "E");
    check("event turned off → not posted", resolveDestination(settings({ categories: { channels: { channelId: "L", design: null } }, events: { channel_update: { enabled: false, channelId: null, design: null } } }), true, ev) === null);
    check("event design wins over category design", resolveDestination(settings({ categories: { channels: { channelId: "L", design: catDesign } }, events: { channel_update: { enabled: true, channelId: null, design: embedDesign } } }), true, ev)?.design === embedDesign);
    check("category design used when event has none", resolveDestination(settings({ categories: { channels: { channelId: "L", design: catDesign } } }), true, ev)?.design === catDesign);

    // Ignored channels and categories: an event in one isn't posted (a thread's message counts as its channel's and category's).
    const msgIn = (channelId: string | null, extra: Record<string, unknown> = {}) => sampleEvent({ event: "message_delete", category: "messages", channelId, extra });
    const parents: Record<string, string> = { T1: "C1", C1: "CAT1", C2: "CAT2" };
    const parentsOf = (id: string) => { const out: string[] = []; for (let p = parents[id]; p; p = parents[p]) out.push(p); return out; };
    const ign = (ignoreIds: string[]) => settings({ categories: { messages: { channelId: "L", design: null, ignoreIds } } });
    check("ignored channel → not posted", resolveDestination(ign(["C1"]), true, msgIn("C1"), parentsOf) === null);
    check("channel in an ignored category → not posted", resolveDestination(ign(["CAT1"]), true, msgIn("C1"), parentsOf) === null);
    check("thread of an ignored channel → not posted", resolveDestination(ign(["C1"]), true, msgIn("T1"), parentsOf) === null);
    check("thread in an ignored category → not posted", resolveDestination(ign(["CAT1"]), true, msgIn("T1"), parentsOf) === null);
    check("other channels still posted", resolveDestination(ign(["C1", "CAT1"]), true, msgIn("C2"), parentsOf)?.channelId === "L");
    check("event with no channel still posted", resolveDestination(ign(["C1"]), true, msgIn(null), parentsOf)?.channelId === "L");
    check("deleted channel's saved parent counts", resolveDestination(ign(["CAT9"]), true, msgIn("GONE", { parentId: "CAT9" }), parentsOf) === null);
    check("ignore list is per category", resolveDestination(settings({ categories: { channels: { channelId: "L", design: null }, messages: { channelId: "M", design: null, ignoreIds: ["C1"] } } }), true, { ...ev, channelId: "C1" }, parentsOf)?.channelId === "L");

    const ph = auditPlaceholders(ev, "Guild");
    check("{changes} spells out the change", ph["{changes}"]!.includes("general") && ph["{changes}"]!.includes("chat"), ph["{changes}"]);
    check("{reason} empty when none", ph["{reason}"] === "");
    check("{server} is the server name", ph["{server}"] === "Guild");
    const permEv = sampleEvent({ event: "role_update", category: "roles", changes: [{ key: "permissions", before: ["BanMembers"], after: ["KickMembers"] }] });
    const pc = auditPlaceholders(permEv, "G")["{changes}"]!;
    check("permission changes read + / −", pc.includes("+ Kick Members") && pc.includes("− Ban Members"), pc);

    const huge = sampleEvent({ event: "message_delete", category: "messages", extra: { content: "z".repeat(10_000) } });
    const msg = renderAuditMessage(huge, null, "G") as { embeds?: { description?: string; fields?: { value: string }[]; title?: string }[] };
    const size = JSON.stringify(msg.embeds ?? []).length;
    check("built-in design renders an embed", Boolean(msg.embeds?.length));
    check("a huge message stays under Discord's limits", size < 6000, String(size));
    const custom = renderAuditMessage(ev, embedDesign, "G") as { embeds?: { title?: string }[] };
    check("custom design is used and filled", custom.embeds?.[0]?.title === "custom Channel updated", custom.embeds?.[0]?.title);
    check("every category has a default design", AUDIT_CATEGORIES.every((c) => defaultAuditDesign(c).format === "embed"));

    let now2 = 0;
    const timers2: { at: number; fn: () => void }[] = [];
    const sent: string[] = [];
    const burst = createBurstMerger({
        limit: 5, windowMs: 5000, now: () => now2,
        schedule: (fn, ms) => { timers2.push({ at: now2 + ms, fn }); },
        sendSummary: (_c, events) => { sent.push(`summary:${events.length}`); },
    });
    const pushOne = (e: AuditEvent) => { if (burst.push("L", e)) sent.push(`one:${e._id}`); };
    for (let i = 0; i < 12; i++) { pushOne(sampleEvent({ _id: `g:${i}` })); now2 += 100; }
    check("burst: first 5 sent one by one", sent.filter((s) => s.startsWith("one:")).length === 5);
    now2 = 5000;
    for (const t of timers2.splice(0)) if (t.at <= now2) t.fn();
    check("burst: the rest become one summary of 7", sent.at(-1) === "summary:7", sent.join(","));
    now2 = 20_000;
    pushOne(sampleEvent({ _id: "g:later" }));
    check("burst: quiet again → sent normally", sent.at(-1) === "one:g:later");

    const broken: string[] = [];
    await handleAuditEvent(ev, {
        settings: async () => settings({ categories: { channels: { channelId: "gone", design: null } } }),
        loggingOn: async () => true,
        guildName: () => "G",
        post: async () => { throw Object.assign(new Error("Unknown Channel"), { code: 10003 }); },
        markBroken: async (_g, key, reason) => { broken.push(`${key}:${reason}`); },
        clearBroken: async () => {},
        push: (channelId, e, send) => send(channelId, e),
    });
    check("deleted log channel → setting marked broken", broken.length === 1 && broken[0]!.startsWith("channels:"), broken.join());

    let posted = 0;
    await handleAuditEvent(ev, {
        settings: async () => settings({ categories: { channels: { channelId: "L", design: null } } }),
        loggingOn: async () => false,
        guildName: () => "G",
        post: async () => { posted++; },
        markBroken: async () => {}, clearBroken: async () => {},
        push: (channelId, e, send) => send(channelId, e),
    });
    check("Logs off → nothing posted", posted === 0);
}

/* ---------------------------------------------------------------- migration, security bridge */
{
    const all = {
        member_join: "c1", member_leave: "c2", member_kick: "c3", member_ban: "c4", message_delete: "c5",
        channel_create: "c6", channel_delete: "c7", role_update: "c8", generic: "G",
    };
    const m = migrateAuditChannels(all);
    check("old channels → same events", m.events.member_join?.channelId === "c1" && m.events.member_role_add?.channelId === "c8" && m.events.member_role_remove?.channelId === "c8" && m.events.channel_delete?.channelId === "c7");
    check("migrated events stay on", Object.values(m.events).every((e) => e?.enabled === true && e.design === null));
    check("exactly 9 events migrated (role_update is two)", Object.keys(m.events).length === 9);
    check("generic → defaults of the 5 old categories", ["channels", "roles", "members", "moderation", "messages"].every((c) => m.categories[c]?.channelId === "G") && Object.keys(m.categories).length === 5);
    const none = migrateAuditChannels({ member_join: "", member_leave: "", member_kick: "", member_ban: "", message_delete: "", channel_create: "", channel_delete: "", role_update: "", generic: "" });
    check("nothing set → nothing migrated", Object.keys(none.events).length === 0 && Object.keys(none.categories).length === 0);
    check("missing old config → nothing migrated", Object.keys(migrateAuditChannels(undefined).events).length === 0);

    const actor = { id: "u1", name: "mod", isBot: false };
    check("channel_delete with actor → security event", JSON.stringify(securityEventFor(sampleEvent({ event: "channel_delete", actor }))) === JSON.stringify({ event: "channel_delete", executorId: "u1", targetId: "c1" }));
    check("no actor → no security event", securityEventFor(sampleEvent({ event: "channel_delete", actor: null })) === null);
    check("role given → role_grant", securityEventFor(sampleEvent({ event: "member_role_add", actor, target: { type: "member", id: "m1", name: "x" } }))?.event === "role_grant");
    check("unrelated event → none", securityEventFor(sampleEvent({ event: "emoji_create", actor })) === null);
}

/* ---------------------------------------------------------------- review fixes */
{
    const T = T0;
    // 1. One audit entry → two events must not share an id.
    const a1 = auditEventId({ guildId: "g", event: "member_role_add", auditEntryId: "9", target: null, at: T });
    const a2 = auditEventId({ guildId: "g", event: "member_role_remove", auditEntryId: "9", target: null, at: T });
    check("fix: parts of one entry get different ids", a1 !== a2 && a1 === "g:9:member_role_add", `${a1} ${a2}`);

    // 2. A log channel in another server is refused.
    check("fix: channel in another server is not usable", !isUsableLogChannel({ guildId: "other", isTextBased: () => true, send: () => {} }, "g"));
    check("fix: channel in this server is usable", isUsableLogChannel({ guildId: "g", isTextBased: () => true, send: () => {} }, "g"));
    check("fix: no channel is not usable", !isUsableLogChannel(null, "g"));

    // 3. A partial delete pairs with the moderator's entry; a known author is not assumed to be the deleter.
    {
        let now = T0.getTime();
        const timers: { at: number; fn: () => void; dead: boolean }[] = [];
        const out: AuditEvent[] = [];
        const c = createCorrelator({
            windowMs: 3000, emit: (e) => out.push(e), now: () => now,
            schedule: (fn, ms) => { const t = { at: now + ms, fn, dead: false }; timers.push(t); return t; },
            cancel: (t) => { (t as { dead: boolean }).dead = true; },
        });
        const partial = messageDeletePart({ id: "m9", guildId: "g", channelId: "ch1", partial: true, content: null, author: null, attachments: null } as never)!;
        c.gateway(partial);
        const guild = { id: "g" };
        const entry = { id: "77", action: AuditLogEvent.MessageDelete, executorId: "mod", executor: { id: "mod", username: "mod", bot: false }, targetId: "author1", target: { id: "author1" }, reason: null, changes: [], extra: { channel: { id: "ch1" }, count: 1 }, createdAt: T0 };
        for (const p of fromAuditEntry(entry, guild)) c.audit(p);
        now += 3000; for (const t of timers) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); }
        check("fix: partial delete + moderator entry → one event", out.length === 1 && out[0]?.actor?.id === "mod", `${out.length} ${out.map((e) => e.actor?.id).join()}`);
        const full = messageDeletePart({ id: "m1", guildId: "g", channelId: "ch1", partial: false, content: "hi", author: { id: "a1", username: "a", bot: false }, attachments: new Map() } as never)!;
        check("fix: delete without an entry has no assumed deleter", full.actor === null && full.extra.authorId === "a1");
    }

    // 4. The saver's database connection is retried until it works.
    {
        let tries = 0;
        const waits: number[] = [];
        const col = await connectWithRetry(async () => { tries++; if (tries < 3) throw new Error("down"); return "ok"; }, { sleep: async (ms) => { waits.push(ms); } });
        check("fix: audit DB connect retries with backoff", col === "ok" && tries === 3 && waits.join() === "1000,2000", waits.join());
    }

    // 5. The bot's own actions don't count against it in /security.
    const botActor = { id: "BOT", name: "Robtic", isBot: true };
    check("fix: actions by the bot itself are not counted", securityEventFor(sampleEvent({ event: "member_kick", actor: botActor }), "BOT") === null);
    check("fix: other actors still counted", securityEventFor(sampleEvent({ event: "member_kick", actor: { id: "u1", name: "m", isBot: false } }), "BOT") !== null);

    // 6. A broken destination isn't retried on every event (invalid-request limit).
    {
        let posts = 0;
        let t = 0;
        const deps = (broken: Record<string, string>) => ({
            settings: async () => ({ guildId: "g", categories: { channels: { channelId: "L", design: null } }, events: {}, broken }),
            loggingOn: async () => true, guildName: () => "G", now: () => t,
            post: async () => { posts++; throw Object.assign(new Error("Missing Permissions"), { code: 50013 }); },
            markBroken: async () => {}, clearBroken: async () => {},
            push: (channelId: string, e: AuditEvent, send: (c: string, e: AuditEvent) => Promise<void>) => send(channelId, e),
        });
        const ev = sampleEvent({ event: "channel_update", guildId: "gb" });
        await handleAuditEvent(ev, deps({ channels: "no_permission" }));
        await handleAuditEvent(ev, deps({ channels: "no_permission" }));
        check("fix: broken channel tried once, then skipped", posts === 1, String(posts));
        t += 5 * 60_000;
        await handleAuditEvent(ev, deps({ channels: "no_permission" }));
        check("fix: broken channel retried after 5 minutes", posts === 2, String(posts));
    }

    // 7. Servers are handled side by side, each in order.
    {
        const order: string[] = [];
        let active = 0;
        let peak = 0;
        await runGrouped([{ g: "a", n: 1 }, { g: "b", n: 1 }, { g: "a", n: 2 }, { g: "c", n: 1 }], (x) => x.g, 2, async (x) => {
            active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 5)); order.push(`${x.g}${x.n}`); active--;
        });
        check("fix: per-server order kept", order.indexOf("a1") < order.indexOf("a2"));
        check("fix: servers run concurrently, capped", peak === 2, String(peak));
    }

    // Migration: the old role_update log was the member role change log.
    const mig = migrateAuditChannels({ role_update: "c8" });
    check("fix: old role_update → role given/removed", mig.events.member_role_add?.channelId === "c8" && mig.events.member_role_remove?.channelId === "c8" && !mig.events.role_update);

    // A mapper that throws never escapes the listener.
    let escaped = false;
    try { collectGateway(() => { throw new Error("odd partial"); }); } catch { escaped = true; }
    check("fix: a throwing mapper is contained", !escaped);
}

/* ---------------------------------------------------------------- the command's user is the author */
{
    const attr = createAttribution({ windowMs: 30_000 });
    const t0 = T0.getTime();
    const bot = { id: "BOT", name: "Robtic System", isBot: true };
    attr.record({ guildId: "g", userId: "mod1", userName: "patric", command: "ban", targets: ["victim"], at: t0 });
    const ban = attr.apply(sampleEvent({ event: "member_ban", category: "moderation", actor: bot, target: { type: "member", id: "victim", name: "v" }, at: new Date(t0 + 2_000) }), "BOT");
    check("command ban: author is the command's user", ban.actor?.id === "mod1" && ban.actor?.name === "patric" && ban.actor?.isBot === false);
    check("command ban: marked as done through the bot", ban.extra.viaBot === true && ban.extra.command === "ban");

    attr.record({ guildId: "g", userId: "mod2", userName: "nour", command: "role", targets: ["roleX"], at: t0 });
    const role = attr.apply(sampleEvent({ event: "member_role_add", category: "roles", actor: bot, target: { type: "member", id: "someone", name: "s" }, extra: { roles: [{ id: "roleX", name: "X" }] }, at: new Date(t0 + 1_000) }), "BOT");
    check("bulk /role: matched by the role given", role.actor?.id === "mod2");

    const other = attr.apply(sampleEvent({ event: "member_kick", actor: bot, target: { type: "member", id: "nobody", name: "n" }, at: new Date(t0 + 1_000) }), "BOT");
    check("a bot action no command asked for stays the bot", other.actor?.id === "BOT" && other.extra.viaBot === undefined);

    const late = attr.apply(sampleEvent({ event: "member_ban", actor: bot, target: { type: "member", id: "victim", name: "v" }, at: new Date(t0 + 60_000) }), "BOT");
    check("too late to be that command → stays the bot", late.actor?.id === "BOT");

    const human = attr.apply(sampleEvent({ event: "member_ban", actor: { id: "x", name: "x", isBot: false }, target: { type: "member", id: "victim", name: "v" }, at: new Date(t0 + 1_000) }), "BOT");
    check("an action by a person is left alone", human.actor?.id === "x");

    check("security: actions done through a command aren't counted twice", securityEventFor(ban, "BOT") === null);
    check("the message shows the command it was done with", auditPlaceholders(ban, "G")["{summary}"]!.includes("/ban"), auditPlaceholders(ban, "G")["{summary}"]);

    // Targets from a slash command's options (users, roles, channels, mentionables, and ids typed as text).
    const ids = commandTargets([{ type: 6, value: "u1" }, { type: 8, value: "r1" }, { type: 3, value: "123456789012345678" }, { type: 3, value: "spam" }, { type: 1, options: [{ type: 7, value: "c1" }] }]);
    check("command targets read from options", ["u1", "r1", "123456789012345678", "c1"].every((x) => ids.includes(x)) && !ids.includes("spam"), ids.join());
    check("prefix targets read from mentions and ids", textTargets("<@123456789012345678> <@&223456789012345678> 323456789012345678 hi").length === 3);
}

/* ---------------------------------------------------------------- clear messages */
{
    const names = { channel: (id: string) => (id === "cat1" ? "Staff" : null), role: () => null };
    const robo = { id: "u1", name: "RoBo", isBot: false };
    const created = sampleEvent({
        event: "channel_create", category: "channels", actor: robo, target: { type: "channel", id: "c9", name: "fddfs" },
        changes: [
            { key: "name", before: null, after: "fddfs" }, { key: "type", before: null, after: 0 }, { key: "parent_id", before: null, after: "cat1" },
            { key: "permission_overwrites", before: null, after: [{ id: "x" }, { id: "y" }] }, { key: "nsfw", before: null, after: false },
            { key: "rate_limit_per_user", before: null, after: 0 }, { key: "flags", before: null, after: 0 },
        ],
    });
    const s = summarize(created, names);
    check("summary: who did what, with mentions", s.line === "<@u1> created text channel <#c9>", s.line);
    check("summary: no '(name)' after mentions", !s.line.includes("(RoBo)"));
    const d = s.details.join("\n");
    check("details: type as a name", d.includes("Text channel"), d);
    check("details: category as a mention", d.includes("<#cat1>"), d);
    check("details: no raw objects, flags or zero defaults", !d.includes("[object Object]") && !/flags|Slowmode|none →/i.test(d), d);
    check("channel type names", channelTypeName(2) === "Voice channel" && channelTypeName(5) === "Announcement channel" && channelTypeName(15) === "Forum channel");

    const deleted = summarize(sampleEvent({ event: "channel_delete", actor: robo, target: { type: "channel", id: "c9", name: "fddfs" }, changes: [{ key: "type", before: 2, after: null }] }), names);
    check("deleted channel: named in bold, not a broken mention", deleted.line === "<@u1> deleted voice channel **#fddfs**", deleted.line);

    const updated = summarize(sampleEvent({ event: "channel_update", actor: robo, target: { type: "channel", id: "c9", name: "chat" }, changes: [{ key: "name", before: "general", after: "chat" }, { key: "rateLimitPerUser", before: 0, after: 30 }] }), names);
    check("update: before → after, readable", updated.details.some((l) => l.includes("general") && l.includes("chat")) && updated.details.some((l) => l.includes("30s")), updated.details.join(" | "));

    const roleGiven = summarize(sampleEvent({ event: "member_role_add", category: "roles", actor: robo, target: { type: "member", id: "m1", name: "nour" }, extra: { roles: [{ id: "r1", name: "VIP" }] } }), names);
    check("role given: who, which role, to whom", roleGiven.line === "<@u1> gave <@&r1> to <@m1>", roleGiven.line);

    // Every catalogue event has its own summary (no generic fallback text).
    const generic = AUDIT_EVENTS.filter((ev) => summarize(sampleEvent({ event: ev.key, category: ev.category, actor: robo, target: { type: "member", id: "t1", name: "t" } }), names).line.includes(" — "));
    check("every event has a written summary", generic.length === 0, generic.map((g) => g.key).join(","));

    // The built-in message: event title, summary, the Details button (customizable, can be hidden).
    const msg = renderAuditMessage(created, null, "G", { names, button: { show: true, label: "Details", emoji: "", style: "secondary" } }) as { embeds?: { description?: string; title?: string }[]; components?: { components: { custom_id?: string; label?: string }[] }[] };
    const body = JSON.stringify(msg.embeds);
    check("message: no unfilled {placeholders}", !/\{[a-z.]+\}/i.test(body), body);
    check("message: shows the summary line", body.includes("created text channel"));
    check("message: Details button", msg.components?.[0]?.components?.[0]?.label === "Details" && String(msg.components?.[0]?.components?.[0]?.custom_id).startsWith("al:d:"));
    const hidden = renderAuditMessage(created, null, "G", { names, button: { show: false, label: "Details", emoji: "", style: "secondary" } }) as { components?: unknown[] };
    check("message: button can be hidden", !hidden.components?.length);
    const noDetails = renderAuditMessage(sampleEvent({ event: "member_join", category: "members", actor: robo, target: { type: "member", id: "u1", name: "RoBo" } }), null, "G", { names, button: { show: true, label: "Details", emoji: "", style: "secondary" } }) as { components?: unknown[] };
    check("message: no button when there is nothing more to show", !noDetails.components?.length);
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
