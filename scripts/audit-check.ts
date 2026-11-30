/**
 * Audit log checks — no Discord, no Redis, no MongoDB: fakes stand in for each.
 */
import "./_english";
import { AUDIT_CATEGORIES, AUDIT_EVENTS, auditEventId, auditExpiry, capExtra } from "@constants";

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

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
