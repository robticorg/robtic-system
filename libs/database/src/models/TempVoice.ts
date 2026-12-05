import { Schema, model, type Document } from "mongoose";

// Temp voice (Documents/temp_voice.md §8). `tempvoicesettings` is written by the Robtic Voice dashboard (hubs, board,
// rules); the bot only adds `fixedBoards`, the messages it posted for hubs with one fixed board. `tempvoicerooms` and
// `tempvoiceprefs` are the bot's: open rooms (the dashboard's Overview reads them) and each member's remembered settings.

export interface ITempVoiceSettings extends Document {
    guildId: string;
    hubs?: unknown[];
    board?: Record<string, unknown>;
    rules?: Record<string, unknown>;
    /** Fixed boards the bot posted: one per channel (hubs sharing a channel share it). */
    fixedBoards?: { channelId: string; messageId: string; signature: string }[];
    updatedAt?: Date;
}

const settingsSchema = new Schema<ITempVoiceSettings>(
    {
        guildId: { type: String, required: true, unique: true },
        hubs: { type: [Schema.Types.Mixed], default: undefined },
        board: { type: Schema.Types.Mixed, default: undefined },
        rules: { type: Schema.Types.Mixed, default: undefined },
        fixedBoards: { type: [{ _id: false, channelId: String, messageId: String, signature: String }], default: undefined },
    },
    { collection: "tempvoicesettings", strict: false, timestamps: false },
);

export const TempVoiceSettings = model<ITempVoiceSettings>("TempVoiceSettings", settingsSchema);

export interface ITempVoiceRoom extends Document {
    guildId: string;
    channelId: string;
    hubId: string;
    /** Its {count} in the hub. */
    number: number;
    ownerId: string;
    ownerName: string;
    name: string;
    /** People in it now (the dashboard shows it). */
    members: number;
    locked: boolean;
    hidden: boolean;
    chatLocked: boolean;
    trusted: string[];
    blocked: string[];
    /** When it last went empty (null while someone is in it): the delete timer runs from here. */
    emptySince: Date | null;
    boardMessageId: string | null;
    /** What the board in the room's chat shows (boardSignature), so it is edited when the server's board changes. */
    boardSignature: string | null;
    /** Recent renames (ms), for Discord's 2-per-10-minutes limit. */
    renames: number[];
    createdAt: Date;
    closedAt: Date | null;
}

const roomSchema = new Schema<ITempVoiceRoom>(
    {
        guildId: { type: String, required: true, index: true },
        channelId: { type: String, required: true, unique: true },
        hubId: { type: String, required: true },
        number: { type: Number, default: 1 },
        ownerId: { type: String, required: true },
        ownerName: { type: String, default: "" },
        name: { type: String, default: "" },
        members: { type: Number, default: 0 },
        locked: { type: Boolean, default: false },
        hidden: { type: Boolean, default: false },
        chatLocked: { type: Boolean, default: false },
        trusted: { type: [String], default: [] },
        blocked: { type: [String], default: [] },
        emptySince: { type: Date, default: null },
        boardMessageId: { type: String, default: null },
        boardSignature: { type: String, default: null },
        renames: { type: [Number], default: [] },
        closedAt: { type: Date, default: null },
    },
    { collection: "tempvoicerooms", timestamps: { createdAt: true, updatedAt: false } },
);
roomSchema.index({ guildId: 1, closedAt: 1 });
roomSchema.index({ guildId: 1, ownerId: 1, closedAt: 1 });

export const TempVoiceRoom = model<ITempVoiceRoom>("TempVoiceRoom", roomSchema);

export interface ITempVoicePref extends Document {
    guildId: string;
    userId: string;
    name: string | null;
    limit: number | null;
    locked: boolean;
    hidden: boolean;
    chatLocked: boolean;
    trusted: string[];
    blocked: string[];
}

const prefSchema = new Schema<ITempVoicePref>(
    {
        guildId: { type: String, required: true },
        userId: { type: String, required: true },
        name: { type: String, default: null },
        limit: { type: Number, default: null },
        locked: { type: Boolean, default: false },
        hidden: { type: Boolean, default: false },
        chatLocked: { type: Boolean, default: false },
        trusted: { type: [String], default: [] },
        blocked: { type: [String], default: [] },
    },
    { collection: "tempvoiceprefs", timestamps: true },
);
prefSchema.index({ guildId: 1, userId: 1 }, { unique: true });

export const TempVoicePref = model<ITempVoicePref>("TempVoicePref", prefSchema);
