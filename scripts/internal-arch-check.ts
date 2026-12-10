/**
 * Queue / worker / outbox architecture checks — no Redis, no MongoDB, no Discord: the worker
 * processor runs with in-memory stores.
 */
import "./_english";
import { UnrecoverableError } from "bullmq";
import { GLOBAL_CONCURRENCY, DEFAULT_JOB_OPTIONS, jobIds, redisConnection, type DiscordOutboxJob, type InviteJob } from "@queue";
import { processInviteJoin, processInviteLeave, type InviteHistoryStore } from "@core/invites";
import { processInvitesJob } from "../apps/worker/src/processors/invites";
import { processOutboxJob } from "../apps/bot/src/services/discord-outbox";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

const G = "123456789012345678";
const U = "234567890123456789";
const INVITER = "345678901234567890";

// ── Queue foundation ─────────────────────────────────────────────────────────────────────────
{
    const c = redisConnection("redis://user:p%40ss@robtic-redis:6380/2") as Record<string, unknown>;
    check("queue: REDIS_URL parsed for BullMQ", c.host === "robtic-redis" && c.port === 6380 && c.password === "p@ss" && c.db === 2 && c.maxRetriesPerRequest === null);
    let threw = false;
    try { redisConnection(""); } catch { threw = true; }
    check("queue: no REDIS_URL is a clear error, never a hardcoded host", threw);
    const at = new Date("2026-10-05T12:00:00Z");
    check("queue: job ids are deterministic", jobIds.inviteJoin(G, U, at) === jobIds.inviteJoin(G, U, new Date(at)));
    check("queue: job ids never contain ':' (BullMQ rule)", !jobIds.inviteJoin(G, U, at).includes(":") && !jobIds.inviteLeaveAnnouncement(G, U, at.toISOString()).includes(":"));
    check("queue: invites run one at a time across all workers", GLOBAL_CONCURRENCY.invites === 1);
    check("queue: retries with exponential backoff, bounded", DEFAULT_JOB_OPTIONS.attempts === 6 && (DEFAULT_JOB_OPTIONS.backoff as { type: string }).type === "exponential");
}

// ── Worker: invites jobs (in-memory MongoDB stand-ins) ───────────────────────────────────────
function memoryStores() {
    const joins: Array<{ guildId: string; inviteeId: string; inviterId: string | null; source: "invite" | "vanity" | "unknown"; joinedAt: Date; leftAt: Date | null; fake: boolean }> = [];
    let failNextRecord = false;
    const history: InviteHistoryStore = {
        hasRealJoinSince: async (g, i, since) => joins.some(j => j.guildId === g && j.inviteeId === i && !j.fake && j.joinedAt >= since),
        record: async entry => {
            if (failNextRecord) { failNextRecord = false; throw new Error("MongoNetworkError: transient"); }
            if (joins.some(j => j.guildId === entry.guildId && j.inviteeId === entry.inviteeId && j.joinedAt.getTime() === entry.joinedAt.getTime())) return false;
            joins.push({ ...entry, leftAt: null });
            return true;
        },
        closeLatest: async (g, i, at) => {
            const open = joins.filter(j => j.guildId === g && j.inviteeId === i && j.leftAt === null).sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime())[0];
            const row = open ?? joins.find(j => j.guildId === g && j.inviteeId === i && j.leftAt?.getTime() === at.getTime());
            if (open) open.leftAt = at;
            return row ? { inviterId: row.inviterId, source: row.source } : null;
        },
    };
    return { joins, history, failNext: () => { failNextRecord = true; } };
}

await (async () => {
    const mem = memoryStores();
    const outbox = new Map<string, DiscordOutboxJob>();
    const deps = {
        join: (input: Parameters<typeof processInviteJoin>[0]) => processInviteJoin(input, { history: mem.history }),
        leave: (input: Parameters<typeof processInviteLeave>[0]) => processInviteLeave(input, { history: mem.history }),
        // BullMQ dedupes by job id — the map does the same.
        announce: async (job: DiscordOutboxJob, jobId: string) => { if (!outbox.has(jobId)) outbox.set(jobId, job); },
    };
    const joinedAt = "2026-10-05T12:00:00.000Z";
    const joinJob: InviteJob = { kind: "join", guildId: G, memberId: U, joinedAt, used: { code: "abc", inviterId: INVITER, uses: 4, maxUses: 0 }, requestId: "r1" };

    const first = await deps.join && await processInvitesJob(joinJob, deps);
    check("worker: join succeeds — history written", mem.joins.length === 1 && (first as { recorded: boolean }).recorded);
    check("worker: join queues exactly one announcement for the Gateway", outbox.size === 1 && [...outbox.values()][0]!.kind === "invite-join-announcement");

    await processInvitesJob(joinJob, deps);
    check("worker: the same join again is idempotent — no second row or announcement", mem.joins.length === 1 && outbox.size === 1);

    // A transient failure mid-job: BullMQ retries it; the retry must not double anything.
    const mem2 = memoryStores();
    const deps2 = { ...deps, join: (input: Parameters<typeof processInviteJoin>[0]) => processInviteJoin(input, { history: mem2.history }) };
    mem2.failNext();
    let retried = false;
    try { await processInvitesJob(joinJob, deps2); } catch { retried = true; }
    check("worker: a transient DB error throws, so BullMQ retries", retried && !(retried && false));
    await processInvitesJob(joinJob, deps2);
    check("worker: the retry completes without duplicating the join", mem2.joins.length === 1);

    let permanent: unknown = null;
    try { await processInvitesJob({ ...joinJob, memberId: "not-an-id" }, deps); } catch (e) { permanent = e; }
    check("worker: invalid job data fails permanently (no retry)", permanent instanceof UnrecoverableError);

    const leaveAt = "2026-10-06T12:00:00.000Z";
    const leaveJob: InviteJob = { kind: "leave", guildId: G, memberId: U, memberName: "raouf", leftAt: leaveAt, requestId: "r2" };
    await processInvitesJob(leaveJob, deps);
    const leaveAnnouncement = [...outbox.values()].find(j => j.kind === "invite-leave-announcement");
    check("worker: leave closes the join and announces who invited them",
        mem.joins[0]!.leftAt?.toISOString() === leaveAt && leaveAnnouncement?.kind === "invite-leave-announcement" && leaveAnnouncement.inviterId === INVITER);

    outbox.clear();
    await processInvitesJob(leaveJob, deps);
    const replay = [...outbox.values()][0];
    check("worker: a retried leave still knows the inviter (finds the join it already closed)", replay?.kind === "invite-leave-announcement" && replay.inviterId === INVITER);

    const rejoin: InviteJob = { ...joinJob, joinedAt: "2026-10-07T12:00:00.000Z", requestId: "r3" };
    await processInvitesJob(rejoin, deps);
    check("worker: rejoin inside the window is recorded as fake", mem.joins[1]?.fake === true);
})();

// ── Gateway: outbox job → Discord post ───────────────────────────────────────────────────────
await (async () => {
    const posted: string[] = [];
    const fakeGuild = { id: G } as never;
    const deps = {
        guild: (id: string) => (id === G ? fakeGuild : undefined),
        announceJoin: async (_g: unknown, memberId: string) => { posted.push(`join:${memberId}`); },
        announceLeave: async (_g: unknown, name: string, joined: { inviterId: string | null } | null) => { posted.push(`leave:${name}:${joined?.inviterId}`); },
    };
    const r1 = await processOutboxJob({ kind: "invite-join-announcement", guildId: G, memberId: U, used: null, requestId: "x" }, deps as never);
    const r2 = await processOutboxJob({ kind: "invite-leave-announcement", guildId: G, memberId: U, memberName: "raouf", source: "invite", inviterId: INVITER, requestId: "x" }, deps as never);
    check("gateway: outbox join → announce", r1 === "sent" && posted[0] === `join:${U}`);
    check("gateway: outbox leave → announce with the inviter", r2 === "sent" && posted[1] === `leave:raouf:${INVITER}`);
    const r3 = await processOutboxJob({ kind: "invite-join-announcement", guildId: "999999999999999999", memberId: U, used: null, requestId: "x" }, deps as never);
    check("gateway: a guild the bot left is skipped, not retried", r3 === "skipped" && posted.length === 2);

    const failing = { ...deps, announceJoin: async () => { throw new Error("Discord 503"); } };
    let threw = false;
    try { await processOutboxJob({ kind: "invite-join-announcement", guildId: G, memberId: U, used: null, requestId: "x" }, failing as never); } catch { threw = true; }
    check("gateway: a failed Discord post throws, so the outbox retries it", threw);
})();

if (failures > 0) {
    console.log(`\n${failures} check(s) failed.`);
    process.exit(1);
}
console.log("\nAll internal architecture checks passed.");
