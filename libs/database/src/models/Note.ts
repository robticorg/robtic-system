import { Schema, model, type Document } from "mongoose";

export interface INote extends Document {
    /** The server the note was written in: notes are per server. */
    guildId?: string;
    userId: string;
    content: string;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date;
}

const noteSchema = new Schema<INote>(
    {
        guildId: { type: String },
        userId: { type: String, required: true },
        content: { type: String, required: true },
        createdBy: { type: String, required: true },
    },
    { timestamps: true }
);

noteSchema.index({ guildId: 1, userId: 1, createdAt: -1 });

export const Note = model<INote>("Note", noteSchema);
