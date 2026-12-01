import { Schema, model, type Document } from "mongoose";

/** A server's last warning number: the next warning gets `last + 1` (atomic $inc), so a number is never reused. */
export interface IWarnCounter extends Document {
    guildId: string;
    last: number;
}

const warnCounterSchema = new Schema<IWarnCounter>({
    guildId: { type: String, required: true, unique: true },
    last: { type: Number, default: 0 },
});

export const WarnCounter = model<IWarnCounter>("WarnCounter", warnCounterSchema);
