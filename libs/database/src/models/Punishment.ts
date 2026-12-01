import { Schema, model, type Document } from "mongoose";

export interface IPunishment extends Document {
    caseId: string;
    guildId: string;
    userId: string;
    moderatorId: string;
    type: "warn" | "mute" | "tempban" | "ban" | "kick";
    reason: string;
    duration: number | null;
    expiresAt: Date | null;
    active: boolean;
    appealed: boolean;
    appealReason: string | null;
    /** Warnings only: the server's warning number (1, 2, 3…), never reused. */
    warnNo: number | null;
    /** Who removed it (a warning removed with /warn remove or the dashboard), and when. */
    removedBy: string | null;
    removedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

const punishmentSchema = new Schema<IPunishment>(
    {
        /** `CASE-00001`, numbered per server: unique within its server (see the index below), not across servers. */
        caseId: { type: String, required: true },
        guildId: { type: String, required: true, index: true },
        userId: { type: String, required: true, index: true },
        moderatorId: { type: String, required: true },
        type: {
            type: String,
            enum: ["warn", "mute", "tempban", "ban", "kick"],
            required: true,
        },
        reason: { type: String, required: true },
        duration: { type: Number, default: null },
        expiresAt: { type: Date, default: null, index: true },
        active: { type: Boolean, default: true, index: true },
        appealed: { type: Boolean, default: false },
        appealReason: { type: String, default: null },
        warnNo: { type: Number, default: null },
        removedBy: { type: String, default: null },
        removedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

punishmentSchema.index({ guildId: 1, caseId: 1 }, { unique: true });
punishmentSchema.index({ guildId: 1, userId: 1, active: 1 });
punishmentSchema.index({ expiresAt: 1, active: 1 });
// A warning number is unique in its server (only warnings have one).
punishmentSchema.index({ guildId: 1, warnNo: 1 }, { unique: true, partialFilterExpression: { warnNo: { $type: "number" } } });

export const Punishment = model<IPunishment>("Punishment", punishmentSchema);
