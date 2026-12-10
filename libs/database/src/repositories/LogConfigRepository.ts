import { LogConfig, type ILogConfig } from "@database/models/LogConfig";
import type { LogKey } from "@constants";

export class LogConfigRepository {
    /** The shared row for a key (what /setup-log manages). */
    static async findByKey(key: LogKey): Promise<ILogConfig | null> {
        return LogConfig.findOne({ key, guildId: null });
    }

    /** Where a server's `key` logs go: its own row if it set one, otherwise the shared row. */
    static async findFor(key: LogKey, guildId: string | null | undefined): Promise<ILogConfig | null> {
        if (guildId) {
            const own = await LogConfig.findOne({ key, guildId });
            if (own) return own;
        }
        return LogConfigRepository.findByKey(key);
    }

}
