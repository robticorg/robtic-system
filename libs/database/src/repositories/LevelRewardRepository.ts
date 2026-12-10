import { LevelReward, type ILevelReward } from "@database/models/LevelReward";

export class LevelRewardRepository {
    /** Sets (or replaces) the levels a role requires. The caller guarantees at least one is given. */
    static async set(guildId: string, roleId: string, messageLevel: number | null, voiceLevel: number | null): Promise<ILevelReward> {
        return LevelReward.findOneAndUpdate(
            { guildId, roleId },
            { $set: { messageLevel, voiceLevel } },
            { upsert: true, returnDocument: "after" }
        );
    }

    static async remove(guildId: string, roleId: string): Promise<boolean> {
        const result = await LevelReward.deleteOne({ guildId, roleId });
        return result.deletedCount > 0;
    }

    /** Every level reward in the guild, easiest first. */
    static async getAll(guildId: string): Promise<ILevelReward[]> {
        const rows = await LevelReward.find({ guildId });
        return rows.sort((a, b) => ((a.messageLevel ?? 0) + (a.voiceLevel ?? 0)) - ((b.messageLevel ?? 0) + (b.voiceLevel ?? 0)));
    }
}
