import { Events } from "discord.js";
import type { EventConfig } from "@typings/event";
import { isRedisConfigured } from "@queue";
import { onShutdown } from "@core/shutdown";
import { flushAuditLog, setAuditBotId } from "@bot/features/audit-log";
import { startAuditPoster } from "@bot/features/audit-log/poster";

let started = false;

/**
 * Once logged in: post audit events to log channels (needs Redis: the poster reads the stream), and flush what's
 * waiting on shutdown.
 */
export default {
    name: Events.ClientReady,
    once: true,
    execute(client) {
        if (started) return;
        started = true;
        setAuditBotId(client.user?.id);
        const poster = isRedisConfigured() ? startAuditPoster(client) : null;
        onShutdown("audit-log", async () => { await flushAuditLog(); await poster?.stop(); });
    },
} satisfies EventConfig<Events.ClientReady>;
