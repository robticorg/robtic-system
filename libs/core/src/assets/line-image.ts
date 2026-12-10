import { existsSync } from "fs";
import { readFile } from "fs/promises";
import path from "path";
import { BranchAssetRepository } from "@database/repositories";
import { isBrandedGuild } from "./branding";

/**
 * The separator line image the bot posts (line channels, the activity panel, boost thank-yous).
 *
 * A server's own line (uploaded on the dashboard) wins; Robtic's own servers fall back to the bot-wide line (stored as
 * `line`, else the repository's `images/line.png`). A server's line is kept for LINE_CACHE_MS, so a new upload shows
 * within minutes without a restart.
 */

export interface LineImage {
    data: Buffer;
    /** Send it under this name and reference it as `attachment://<name>`. */
    name: string;
}

const KEY = "line";
const FALLBACK_PATH = path.join(process.cwd(), "images", "line.png");

let cached: Promise<LineImage | null> | null = null;

async function load(): Promise<LineImage | null> {
    const stored = await BranchAssetRepository.get(KEY);
    if (stored) return { data: Buffer.from(stored.data), name: stored.fileName };
    if (existsSync(FALLBACK_PATH)) return { data: await readFile(FALLBACK_PATH), name: "line.png" };
    return null;
}

/** The bot-wide line (/setline, else images/line.png): only Robtic's own servers use it. */
function getSharedLine(): Promise<LineImage | null> {
    cached ??= load().catch(err => {
        cached = null;
        throw err;
    });
    return cached;
}

const LINE_CACHE_MS = 5 * 60_000;
const perGuild = new Map<string, { at: number; line: Promise<LineImage | null> }>();
const guildKey = (guildId: string) => `line:${guildId}`;

/**
 * A server's line: the one it uploaded on the dashboard. Robtic's own servers (ROBTIC_BRANDED_GUILD_IDS) fall back to
 * the bot-wide line; any other server without its own has no line, so nothing is posted.
 */
export function getLineImage(guildId?: string | null): Promise<LineImage | null> {
    if (!guildId) return getSharedLine();
    let entry = perGuild.get(guildId);
    if (!entry || Date.now() - entry.at > LINE_CACHE_MS) {
        const line = BranchAssetRepository.get(guildKey(guildId))
            .then(stored => (stored ? { data: Buffer.from(stored.data), name: stored.fileName } : null))
            .catch(err => { perGuild.delete(guildId); throw err; });
        entry = { at: Date.now(), line };
        perGuild.set(guildId, entry);
    }
    return entry.line.then(own => own ?? (isBrandedGuild(guildId) ? getSharedLine() : null));
}
