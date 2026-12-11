import { Logger } from "@logger";
import { SettingsChange } from "@database/models";
import { ShortcutRepository } from "@database/repositories";

const CTX = "shortcuts";
const EVERY_MS = 3_000;

/**
 * Makes a shortcut saved on the dashboard work within a few seconds.
 *
 * Shortcuts are cached for a minute per server (they're read on every message). The dashboard stamps
 * `settingschanges` on each save; this reads only the stamps newer than the last one seen (one small indexed query
 * for the whole bot) and drops the cache of each server that saved. The minute-long cache stays as the fallback.
 *
 * Starts from the newest stamp already stored rather than from the bot's clock: the stamps carry the dashboard's
 * time, and a dashboard clock a little behind the bot's would otherwise hide every save.
 */
export async function watchShortcutChanges(): Promise<void> {
    const newest = await SettingsChange.findOne({ section: "shortcuts" }).sort({ at: -1 }).lean().catch(() => null);
    let since = newest?.at ?? new Date(0);

    const tick = async (): Promise<void> => {
        const changed = await SettingsChange.find({ section: "shortcuts", at: { $gt: since } }).sort({ at: 1 }).lean();
        for (const row of changed) {
            ShortcutRepository.invalidate(row.guildId);
            if (row.at > since) since = row.at;
        }
    };

    let running = false;
    setInterval(() => {
        if (running) return;
        running = true;
        tick()
            .catch(err => Logger.warn(`Reading shortcut changes failed: ${(err as Error).message}`, CTX))
            .finally(() => { running = false; });
    }, EVERY_MS).unref?.();
}
