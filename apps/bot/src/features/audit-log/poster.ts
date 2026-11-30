import { EmbedBuilder, type Client, type MessageCreateOptions } from "discord.js";
import { hostname } from "node:os";
import IORedis from "ioredis";
import { SERVER_LOG_CHANNELS, auditEventDef } from "@constants";
import { AuditLogSettingsRepository } from "@database/repositories";
import type { AuditLogSettingsDoc } from "@database/models/AuditLogSettings";
import { isFeatureEnabled } from "@core/features";
import { Logger } from "@logger";
import { AUDIT_GROUPS, ackAudit, ensureAuditGroups, readAuditBatch, redisConnection, streamClient } from "@queue";
import type { AuditEvent } from "@typings/audit-event";
import { L } from "@utils";
import { inGuildLang } from "@bot/utils/lang";
import { sendToServerLog } from "@bot/utils/server-log";
import { createBurstMerger } from "./burst";
import { resolveDestination } from "./destination";
import { AUDIT_COLORS, DEFAULT_DETAILS_BUTTON, renderAuditMessage } from "./designs";
import { rememberAuditEvent } from "./details-store";
import type { Names } from "./summary";

const CTX = "AuditPoster";
/** Discord errors that mean "this log channel doesn't work": unknown channel, missing access, missing permissions. */
const BROKEN_CODES: Record<number, string> = { 10003: "channel_missing", 50001: "no_access", 50013: "no_permission" };

type Send = (channelId: string, e: AuditEvent) => Promise<void>;

/** After a destination failed, it's tried again at most this often (each failure is an invalid request to Discord). */
export const BROKEN_RETRY_MS = 5 * 60_000;
const lastBrokenTry = new Map<string, number>();

/** A log channel the bot may post a server's events in: text-based and in that same server. */
export function isUsableLogChannel(channel: { guildId?: string | null; isTextBased?: () => boolean; send?: unknown } | null | undefined, guildId: string): boolean {
    return Boolean(channel && channel.guildId === guildId && typeof channel.send === "function" && channel.isTextBased?.());
}

/** Runs `fn` over items, the items of one group in order, up to `limit` groups at once. */
export async function runGrouped<T>(items: T[], groupOf: (x: T) => string, limit: number, fn: (x: T) => Promise<void>): Promise<void> {
    const groups = new Map<string, T[]>();
    for (const x of items) groups.set(groupOf(x), [...(groups.get(groupOf(x)) ?? []), x]);
    const queue = [...groups.values()];
    const worker = async () => { for (let g = queue.shift(); g; g = queue.shift()) for (const x of g) await fn(x); };
    await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, worker));
}

export interface PosterDeps {
    settings(guildId: string): Promise<AuditLogSettingsDoc>;
    loggingOn(guildId: string): Promise<boolean>;
    guildName(guildId: string): string;
    now?: () => number;
    post(channelId: string, payload: MessageCreateOptions, guildId: string): Promise<void>;
    markBroken(guildId: string, key: string, reason: string): Promise<void>;
    clearBroken(guildId: string, key: string): Promise<void>;
    /** The burst merger: sends now, or holds the event for a summary. */
    push(channelId: string, e: AuditEvent, send: Send): void | Promise<void>;
    /** Channel and role names in a server (for readable details). */
    names?(guildId: string): Names;
    /** Keeps the event for its Details button. */
    remember?(e: AuditEvent): Promise<void>;
    /** A channel's parent, then its parent's (thread → channel → category), for the ignore lists. */
    parentsOf?(guildId: string, channelId: string): string[];
}

/** Posts one event where the server's settings say, marking the setting broken when Discord refuses. Never throws. */
export async function handleAuditEvent(e: AuditEvent, deps: PosterDeps): Promise<void> {
    try {
        const settings = await deps.settings(e.guildId);
        const dest = resolveDestination(settings, await deps.loggingOn(e.guildId), e, (id) => deps.parentsOf?.(e.guildId, id) ?? []);
        if (!dest) return;
        // The setting to blame when the channel fails: the event's own channel if it has one, else its category's.
        const owner = settings.events[e.event]?.channelId ? e.event : e.category;
        // A destination known to be broken is retried only every few minutes, not on every event.
        if (settings.broken[owner]) {
            const key = `${e.guildId}:${owner}`;
            const now = (deps.now ?? Date.now)();
            const last = lastBrokenTry.get(key);
            if (last !== undefined && now - last < BROKEN_RETRY_MS) return;
            lastBrokenTry.set(key, now);
        }
        await deps.push(dest.channelId, e, async (channelId, ev) => {
            const button = { ...DEFAULT_DETAILS_BUTTON, ...(settings.categories[ev.category]?.button ?? {}) };
            const payload = renderAuditMessage(ev, dest.design, deps.guildName(ev.guildId), { names: deps.names?.(ev.guildId), button });
            if (!payload) return;
            try {
                await deps.post(channelId, payload, ev.guildId);
                if (button.show && payload.components?.length) await deps.remember?.(ev).catch(() => {});
                if (settings.broken[owner]) { lastBrokenTry.delete(`${ev.guildId}:${owner}`); await deps.clearBroken(ev.guildId, owner); }
            } catch (err) {
                const reason = BROKEN_CODES[(err as { code?: number }).code ?? 0];
                if (reason) await deps.markBroken(ev.guildId, owner, reason);
                else Logger.warn(`Could not post an audit event (${ev.event}): ${(err as Error).message}`, CTX);
            }
        });
    } catch (err) {
        Logger.warn(`Audit event ${e.event} not posted: ${(err as Error).message}`, CTX);
    }
}

/** One message for a burst: "12 × Channel deleted", who did it, and the first few targets. */
export function summaryPayload(events: AuditEvent[]): MessageCreateOptions {
    const first = events[0]!;
    const def = auditEventDef(first.event);
    const actors = [...new Set(events.map((e) => (e.actor ? `<@${e.actor.id}>` : L("Unknown", "غير معروف"))))].slice(0, 10);
    const targets = events.slice(0, 15).map((e) => e.target?.name ?? "—");
    const embed = new EmbedBuilder()
        .setColor(parseInt(AUDIT_COLORS[first.category].slice(1), 16))
        .setTitle(`${events.length} × ${def ? L(def.name, def.nameAr) : first.event}`)
        .setDescription(L(`Too many at once — grouped into one message.`, `كثير بنفس الوقت — جمعناها في رسالة وحدة.`))
        .addFields(
            { name: L("By", "بواسطة"), value: actors.join(", ").slice(0, 1024) },
            { name: L("Targets", "الأهداف"), value: `${targets.join(", ")}${events.length > 15 ? " …" : ""}`.slice(0, 1024) },
        );
    return { embeds: [embed], allowedMentions: { parse: [] } };
}

/** The central log server's channel name for an event, when it has one (see /set-log-guild). */
function serverLogChannel(event: string): string | null {
    const name = event === "member_role_add" || event === "member_role_remove" ? "member-role-update" : event.replace(/_/g, "-");
    return (SERVER_LOG_CHANNELS as readonly string[]).includes(name) ? name : null;
}

/** Reads the `poster` group forever and posts each event. Acks everything it handled — posting is best effort. */
export function startAuditPoster(client: Client): { stop(): Promise<void> } {
    const redis = new IORedis({ ...redisConnection(), lazyConnect: false } as never);
    const stream = streamClient(redis);
    // Only a channel of the event's own server: a channel id from another server counts as missing.
    const post = async (channelId: string, payload: MessageCreateOptions, guildId: string) => {
        const channel = await client.channels.fetch(channelId).catch(() => null);
        if (!isUsableLogChannel(channel as never, guildId)) throw Object.assign(new Error("Unknown Channel"), { code: 10003 });
        await (channel as unknown as { send(p: MessageCreateOptions): Promise<unknown> }).send(payload);
    };
    const burst = createBurstMerger({
        limit: 5,
        windowMs: 5_000,
        sendSummary: (channelId, events) => inGuildLang(events[0]!.guildId, () => post(channelId, summaryPayload(events), events[0]!.guildId)).catch(() => {}),
    });
    const deps: PosterDeps = {
        settings: (g) => AuditLogSettingsRepository.get(g),
        loggingOn: (g) => isFeatureEnabled(g, "logging"),
        guildName: (g) => client.guilds.cache.get(g)?.name ?? g,
        post,
        markBroken: (g, k, r) => AuditLogSettingsRepository.markBroken(g, k, r),
        clearBroken: (g, k) => AuditLogSettingsRepository.clearBroken(g, k),
        // Within the limit the event is sent now; past it, it joins the summary.
        push: async (channelId, e, send) => { if (burst.push(channelId, e)) await send(channelId, e); },
        names: (g) => guildNames(client, g),
        parentsOf: (g, id) => channelParents(client, g, id),
        remember: (e) => rememberAuditEvent(redis, e),
    };

    let running = true;
    const consumer = `gateway-${hostname()}-${process.pid}`;
    const loop = (async () => {
        await ensureAuditGroups(stream);
        while (running) {
            try {
                const batch = await readAuditBatch(stream, AUDIT_GROUPS.poster, consumer, 50, 2_000);
                // Servers side by side (a slow, rate-limited channel holds up only its own server), each in order.
                await runGrouped(batch, (b) => b.event.guildId, 10, async ({ event }) => {
                    await inGuildLang(event.guildId, () => handleAuditEvent(event, deps));
                    const central = serverLogChannel(event.event);
                    if (central) {
                        const payload = renderAuditMessage(event, null, deps.guildName(event.guildId), { names: guildNames(client, event.guildId), button: { ...DEFAULT_DETAILS_BUTTON, show: false } });
                        const embed = (payload?.embeds?.[0] ?? null) as Parameters<typeof EmbedBuilder.from>[0] | null;
                        if (embed) await sendToServerLog(client, event.guildId, central, EmbedBuilder.from(embed)).catch(() => {});
                    }
                });
                await ackAudit(stream, AUDIT_GROUPS.poster, batch.map((b) => b.id));
            } catch (err) {
                Logger.warn(`Audit poster: ${(err as Error).message}`, CTX);
                await new Promise((r) => setTimeout(r, 2_000));
            }
        }
    })();
    return { async stop() { running = false; await loop.catch(() => {}); redis.disconnect(); } };
}


/** Channel and role names from the bot's cache. */
export function guildNames(client: Client, guildId: string): Names {
    const guild = client.guilds.cache.get(guildId);
    return {
        channel: (id) => guild?.channels.cache.get(id)?.name ?? null,
        role: (id) => guild?.roles.cache.get(id)?.name ?? null,
    };
}

/** A channel's parent, then its parent's, from the bot's cache (a thread → its channel → that channel's category). */
export function channelParents(client: Client, guildId: string, channelId: string): string[] {
    const channels = client.guilds.cache.get(guildId)?.channels.cache;
    const out: string[] = [];
    for (let p = channels?.get(channelId)?.parentId; p && out.length < 3; p = channels?.get(p)?.parentId) out.push(p);
    return out;
}
