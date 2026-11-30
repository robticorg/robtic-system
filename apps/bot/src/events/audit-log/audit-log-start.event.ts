import { Events } from "discord.js";
import type { EventConfig } from "@typings/event";
import { isRedisConfigured } from "@queue";
import { onShutdown } from "@internal-api";
import { flushAuditLog, setAuditBotId } from "@bot/features/audit-log";
import { startAuditPoster } from "@bot/features/audit-log/poster";
import { startSecurityBridge } from "@bot/features/audit-log/security-bridge";

let started = false;

/**
 * Once logged in: feed the `/security` rules from the audit log (always), post audit events to log channels (needs
 * Redis: the poster reads the stream), and flush what's waiting on shutdown.
 */
export default {
    name: Events.ClientReady,
    once: true,
    execute(client) {
        if (started) return;
        started = true;
        setAuditBotId(client.user?.id);
        startSecurityBridge(client);
        const poster = isRedisConfigured() ? startAuditPoster(client) : null;
        onShutdown("audit-log", async () => { await flushAuditLog(); await poster?.stop(); });
    },
} satisfies EventConfig<Events.ClientReady>;
