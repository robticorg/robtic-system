import { Events } from "discord.js";
import type { EventConfig } from "@typings/event";
import { isRedisConfigured } from "@queue";
import { onShutdown } from "@internal-api";
import { flushAuditLog } from "@bot/features/audit-log";
import { startAuditPoster } from "@bot/features/audit-log/poster";

let started = false;

/** Once logged in: start posting audit events to log channels, and flush what's waiting on shutdown. */
export default {
    name: Events.ClientReady,
    once: true,
    execute(client) {
        if (started || !isRedisConfigured()) return;
        started = true;
        const poster = startAuditPoster(client);
        onShutdown("audit-log", async () => { await flushAuditLog(); await poster.stop(); });
    },
} satisfies EventConfig<Events.ClientReady>;
