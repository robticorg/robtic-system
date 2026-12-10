import { CommandAccess, type ICommandAccess } from "@database/models/CommandAccess";

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { entries: ICommandAccess[]; expiresAt: number }>();

export class CommandAccessRepository {
    static async listForGuild(guildId: string): Promise<ICommandAccess[]> {
        return CommandAccess.find({ guildId });
    }

    /** Hot-path entry point — read on every command invocation via checkPermissions. */
    static async getCached(guildId: string): Promise<ICommandAccess[]> {
        const cached = cache.get(guildId);
        if (cached && cached.expiresAt > Date.now()) return cached.entries;

        const entries = await this.listForGuild(guildId);
        cache.set(guildId, { entries, expiresAt: Date.now() + CACHE_TTL_MS });
        return entries;
    }

    static async getForCommand(guildId: string, commandName: string): Promise<ICommandAccess | null> {
        const entries = await this.getCached(guildId);
        return entries.find(e => e.commandName === commandName) ?? null;
    }

    static invalidate(guildId: string): void {
        cache.delete(guildId);
    }

}
