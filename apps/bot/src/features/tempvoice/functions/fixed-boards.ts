import type { Client, GuildTextBasedChannel } from "discord.js";
import { TempVoiceRepository } from "@database/repositories";
import { isFeatureEnabled } from "@core/features/is-feature-enabled";
import { Logger } from "@logger";
import { boardMessage, boardSignature } from "../utils/board";

// Hubs that use one fixed board: the bot keeps that message in the hub's channel, the same as the dashboard's Board
// page. Checked every 30 seconds: a new or changed board is posted or edited, a channel no longer used loses its
// board. Hubs that pick the same channel share one board.

const CTX = "tempvoice";
const EVERY_MS = 30_000;

export function startFixedBoards(client: Client): void {
    const run = () => void syncAll(client).catch((e) => Logger.warn(`Fixed boards: ${(e as Error).message}`, CTX));
    run();
    setInterval(run, EVERY_MS).unref?.();
}

async function syncAll(client: Client): Promise<void> {
    for (const guildId of await TempVoiceRepository.guildIds()) {
        const guild = client.guilds.cache.get(guildId);
        if (guild) await syncGuild(guild).catch((e) => Logger.warn(`Guild ${guildId} fixed boards: ${(e as Error).message}`, CTX));
    }
}

async function syncGuild(guild: NonNullable<ReturnType<Client["guilds"]["cache"]["get"]>>): Promise<void> {
    TempVoiceRepository.forget(guild.id);
    const s = await TempVoiceRepository.settings(guild.id);
    if (!s) return;
    const on = await isFeatureEnabled(guild.id, "tempvoice");

    // What should exist: one board per channel picked by a fixed-board hub (only while temp voice is on).
    const wanted = new Map<string, { music: boolean }>();
    if (on) {
        for (const h of s.hubs) {
            if (h.boardPlacement !== "fixed" || !h.boardChannelId) continue;
            const w = wanted.get(h.boardChannelId);
            wanted.set(h.boardChannelId, { music: (w?.music ?? false) || h.music });
        }
    }

    const next: typeof s.fixedBoards = [];
    let changed = false;
    for (const [channelId, hub] of wanted) {
        const channel = guild.channels.cache.get(channelId) as GuildTextBasedChannel | undefined;
        if (!channel?.isTextBased()) continue;
        const signature = boardSignature(s.board.look, s.board.controls, hub);
        const had = s.fixedBoards.find((b) => b.channelId === channelId);
        const existing = had ? await channel.messages.fetch(had.messageId).catch(() => null) : null;
        if (had && existing && had.signature === signature) { next.push(had); continue; }
        const payload = boardMessage(s.board.look, s.board.controls, hub);
        const msg = existing ? await existing.edit(payload as never).catch(() => null) : await channel.send(payload).catch((e) => { Logger.warn(`Guild ${guild.id}: fixed board in ${channelId} not posted: ${(e as Error).message}`, CTX); return null; });
        if (msg) next.push({ channelId, messageId: msg.id, signature });
        changed = true;
    }
    // Channels no longer used: their board goes.
    for (const b of s.fixedBoards) {
        if (wanted.has(b.channelId)) continue;
        const channel = guild.channels.cache.get(b.channelId) as GuildTextBasedChannel | undefined;
        if (channel?.isTextBased()) await channel.messages.delete(b.messageId).catch(() => null);
        changed = true;
    }
    if (changed || next.length !== s.fixedBoards.length) await TempVoiceRepository.setFixedBoards(guild.id, next);
}
