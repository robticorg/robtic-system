import { ComboSettings, type IComboSettings } from "@database/models/ComboSettings";

export class ComboSettingsRepository {
    static async get(guildId: string): Promise<IComboSettings | null> {
        return ComboSettings.findOne({ guildId });
    }

    static async getOrCreate(guildId: string): Promise<IComboSettings> {
        let settings = await ComboSettings.findOne({ guildId });
        if (!settings) settings = await ComboSettings.create({ guildId });
        return settings;
    }

}
