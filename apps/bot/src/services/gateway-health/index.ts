import { writeFile } from "node:fs/promises";
import { ClientManager } from "@core/client-manager";
import { onShutdown } from "@core/shutdown";
import { Logger } from "@logger";
import { stopAllMusicBots } from "@core/music";

const CTX = "gateway";

/** Touched while the Gateway is connected to Discord. Docker's healthcheck reads its age. */
export const HEALTH_FILE = "/tmp/gateway-health";
/** A Gateway that can't stay connected to Discord this long exits, so Docker starts a fresh one. */
const DISCONNECTED_LIMIT_MS = 3 * 60_000;

/** Logs every Discord session of this process out, with a deadline so a stuck close can't hold up a stop. */
async function logOutEverywhere(): Promise<void> {
    await Promise.race([
        Promise.allSettled([ClientManager.getInstance().stop(), stopAllMusicBots()]),
        new Promise(resolve => setTimeout(resolve, 5_000)),
    ]);
}

/**
 * The Gateway's heartbeat for Docker: fresh while the main client is connected; after
 * DISCONNECTED_LIMIT_MS without Discord the process exits and the restart policy brings it back.
 * On a deploy/stop it logs out of Discord before the process ends.
 */
export function startGatewayHealth(): void {
    const manager = ClientManager.getInstance();
    let disconnectedSince = Date.now();

    const tick = () => {
        if (manager.getStatus().online) {
            disconnectedSince = Date.now();
            void writeFile(HEALTH_FILE, String(Date.now())).catch(() => {});
            return;
        }
        if (Date.now() - disconnectedSince > DISCONNECTED_LIMIT_MS) {
            Logger.warn(`Not connected to Discord for ${DISCONNECTED_LIMIT_MS / 60_000} minutes — restarting`, CTX);
            void logOutEverywhere().finally(() => process.exit(1));
        }
    };
    tick();
    const timer = setInterval(tick, 15_000);

    onShutdown("gateway", async () => {
        clearInterval(timer);
        await logOutEverywhere();
    });
}
