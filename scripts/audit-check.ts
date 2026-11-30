/**
 * Audit log checks — no Discord, no Redis, no MongoDB: fakes stand in for each.
 */
import "./_english";
import { AUDIT_CATEGORIES, AUDIT_EVENTS, auditEventId, auditExpiry, capExtra } from "@constants";
import type { AuditEvent } from "@typings/audit-event";
import { AUDIT_STREAM, ackAudit, createAuditProducer, ensureAuditGroups, readAuditBatch, type StreamClient } from "@queue";
import { createCorrelator, type AuditPart } from "../apps/bot/src/features/audit-log/correlator";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

const DAY = 86_400_000;
const T0 = new Date("2026-11-30T12:00:00.000Z");

/* ---------------------------------------------------------------- catalogue, ids, expiry */
{
    check("catalogue has 90 events", AUDIT_EVENTS.length === 90, String(AUDIT_EVENTS.length));
    check("13 categories in page order", AUDIT_CATEGORIES.join(",") === "channels,threads,roles,members,moderation,messages,voice,invites,server,expressions,events,automod,robtic");
    check("every event is in a known category", AUDIT_EVENTS.every((e) => (AUDIT_CATEGORIES as readonly string[]).includes(e.category)));
    check("event keys are unique", new Set(AUDIT_EVENTS.map((e) => e.key)).size === AUDIT_EVENTS.length);
    check("robtic has no stream events", !AUDIT_EVENTS.some((e) => e.category === "robtic"));
    check("every event has an Arabic name", AUDIT_EVENTS.every((e) => e.name && e.nameAr));

    check("channels kept 30 days", auditExpiry("channels", T0).getTime() - T0.getTime() === 30 * DAY);
    check("messages kept 90 days", auditExpiry("messages", T0).getTime() - T0.getTime() === 90 * DAY);

    check("id from audit entry", auditEventId({ guildId: "g", event: "channel_delete", auditEntryId: "9", target: { type: "channel", id: "c1", name: "x" }, at: T0 }) === "g:9");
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
    check("merged: id from the audit entry", out[0]?._id === "g:77" && out[0]?.category === "channels" && out[0]?.reason === "cleanup");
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

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
