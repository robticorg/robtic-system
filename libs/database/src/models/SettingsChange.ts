import { Schema, model, type Document } from "mongoose";

/**
 * "This server's settings for one section just changed", written by the dashboard (robtic-discord) on save.
 *
 * The bot keeps some settings in memory so a message doesn't cost a query; the dashboard writes straight to Mongo, so
 * without a signal a change would only show once that memory expired. One row per server and section, `at` moved on
 * every save. The clock is the dashboard's, so the bot compares stamps only with other stamps, never with its own time.
 */
export interface ISettingsChange extends Document {
    guildId: string;
    section: string;
    at: Date;
}

const settingsChangeSchema = new Schema<ISettingsChange>({
    guildId: { type: String, required: true },
    section: { type: String, required: true },
    at: { type: Date, required: true, index: true },
});

settingsChangeSchema.index({ guildId: 1, section: 1 }, { unique: true });

export const SettingsChange = model<ISettingsChange>("SettingsChange", settingsChangeSchema, "settingschanges");
