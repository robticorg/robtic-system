import { Punishment, type IPunishment } from "@database/models/Punishment";
import { WarnCounter } from "@database/models/WarnCounter";
import { PunishConfigRepository } from "@database/repositories/PunishConfigRepository";
import { MEMBER_PUNISHMENTS } from "@constants";
import { levelPoints, warnPointsOf } from "@constants/warnings";
import { L } from "@utils/lang-context";

/** How many times a new case retries when another one took its number at the same moment. */
const CASE_RETRIES = 5;
const caseNumber = (caseId: string | undefined) => Number(/^CASE-(\d+)$/.exec(caseId ?? "")?.[1] ?? 0);
const formatCase = (n: number) => `CASE-${n.toString().padStart(5, "0")}`;

export class PunishmentRepository {
    /**
     * Records a punishment under the server's next case number (`CASE-00001`, `CASE-00002`, … per server).
     *
     * The number is one past the server's highest, and the (server, case) pair is unique in the database, so two
     * punishments at the same moment can't share a number: the loser of the race tries the next one. Counting the
     * server's cases instead would repeat a number after any deletion.
     */
    static async createCase(data: Omit<Partial<IPunishment>, "caseId"> & { guildId: string }): Promise<IPunishment> {
        for (let attempt = 0; ; attempt++) {
            const last = await Punishment.find({ guildId: data.guildId }, { caseId: 1 }).sort({ createdAt: -1 }).limit(50).lean();
            const next = Math.max(0, ...last.map(p => caseNumber(p.caseId))) + 1 + attempt;
            try {
                return await Punishment.create({ ...data, caseId: formatCase(next) });
            } catch (err) {
                if ((err as { code?: number }).code !== 11000 || attempt >= CASE_RETRIES) throw err;
            }
        }
    }

    /** A case in this server (case numbers repeat across servers). */
    static async findByCaseId(caseId: string, guildId: string): Promise<IPunishment | null> {
        return Punishment.findOne({ caseId, guildId });
    }

    static async findByUser(userId: string, guildId: string): Promise<IPunishment[]> {
        return Punishment.find({ userId, guildId }).sort({ createdAt: -1 });
    }

    static async findAllByUserAndType(userId: string, guildId: string, type: IPunishment["type"]): Promise<IPunishment[]> {
        return Punishment.find({ userId, guildId, type }).sort({ createdAt: -1 });
    }

    static async findExpired(): Promise<IPunishment[]> {
        return Punishment.find({
            active: true,
            expiresAt: { $lte: new Date() },
        });
    }

    static async deactivate(caseId: string, guildId: string): Promise<IPunishment | null> {
        return Punishment.findOneAndUpdate(
            { caseId, guildId },
            { active: false },
            { returnDocument: "after" }
        );
    }

    static async appeal(caseId: string, guildId: string, reason: string): Promise<IPunishment | null> {
        return Punishment.findOneAndUpdate(
            { caseId, guildId },
            { appealed: true, active: false, appealReason: reason },
            { returnDocument: "after" }
        );
    }

    /**
     * A member's punishment level in one server, 0 to 100: the points of that server's cases that weren't appealed
     * (warn +5, mute +10, jail +20). Worked out from the cases rather than kept as a counter, so each server has its
     * own level, the history every server already has gives the right number, and it can't drift. A case removed early
     * (unmute, release) still counts; an appeal takes its points back.
     */
    static async getPunishmentLevel(guildId: string, userId: string): Promise<number> {
        const rows = await Punishment.aggregate<{ _id: string; count: number }>([
            { $match: { guildId, userId, appealed: { $ne: true } } },
            { $group: { _id: "$type", count: { $sum: 1 } } },
        ]);
        const warnPoints = warnPointsOf(await PunishConfigRepository.getCached(guildId).catch(() => null));
        return levelPoints(Object.fromEntries(rows.map((r) => [r._id, r.count])), warnPoints);
    }

    /* ---------------------------------------------------------------- warnings: numbered per server */

    /**
     * Gives the server's older warnings their numbers, once (oldest first), and makes sure its counter is past the
     * highest. Safe to call any time: warnings that already have a number are left alone.
     */
    static async ensureWarnNumbers(guildId: string): Promise<void> {
        const counter = await WarnCounter.findOne({ guildId }).lean();
        const missing = await Punishment.find({ guildId, type: "warn", warnNo: null }, { _id: 1 }).sort({ createdAt: 1 }).lean();
        if (counter && missing.length === 0) return;
        const top = await Punishment.findOne({ guildId, type: "warn", warnNo: { $ne: null } }, { warnNo: 1 }).sort({ warnNo: -1 }).lean();
        let next = Math.max(top?.warnNo ?? 0, counter?.last ?? 0);
        for (const w of missing) {
            next += 1;
            await Punishment.updateOne({ _id: w._id, warnNo: null }, { $set: { warnNo: next } }).catch(() => null);
        }
        await WarnCounter.updateOne({ guildId }, { $max: { last: next } }, { upsert: true });
    }

    /** The server's next warning number (atomic, never reused). */
    static async nextWarnNo(guildId: string): Promise<number> {
        await this.ensureWarnNumbers(guildId);
        const c = await WarnCounter.findOneAndUpdate({ guildId }, { $inc: { last: 1 } }, { upsert: true, returnDocument: "after" }).lean();
        return c!.last;
    }

    /** A member's warnings that still count, newest first. */
    static async activeWarns(guildId: string, userId: string): Promise<IPunishment[]> {
        await this.ensureWarnNumbers(guildId);
        return Punishment.find({ guildId, userId, type: "warn", appealed: { $ne: true } }).sort({ createdAt: -1 });
    }

    /** One warning by its number in this server. */
    static async findWarn(guildId: string, warnNo: number): Promise<IPunishment | null> {
        await this.ensureWarnNumbers(guildId);
        return Punishment.findOne({ guildId, type: "warn", warnNo });
    }

    /** Removes a warning: it stops counting and leaves the list, and stays in the history with who and why. */
    static async removeWarn(guildId: string, warnNo: number, removedBy: string, reason: string | null): Promise<IPunishment | null> {
        return Punishment.findOneAndUpdate(
            { guildId, type: "warn", warnNo, appealed: { $ne: true } },
            { $set: { appealed: true, active: false, appealReason: reason, removedBy, removedAt: new Date() } },
            { returnDocument: "after" },
        );
    }

    /** The punishment step a level reaches; `name` is in the current language. */
    static getLevelInfo(level: number): { role: string | null; roleId: string | null; name: string } {
        if (level >= MEMBER_PUNISHMENTS.permBan.level) return { role: MEMBER_PUNISHMENTS.permBan.name, roleId: MEMBER_PUNISHMENTS.permBan.id, name: L("Permanent ban", "باند دائم") };
        if (level >= MEMBER_PUNISHMENTS.tempBan.level) return { role: MEMBER_PUNISHMENTS.tempBan.name, roleId: MEMBER_PUNISHMENTS.tempBan.id, name: L("Temporary ban", "باند مؤقت") };
        if (level >= MEMBER_PUNISHMENTS.tempMute.level) return { role: MEMBER_PUNISHMENTS.tempMute.name, roleId: MEMBER_PUNISHMENTS.tempMute.id, name: L("Temporary mute", "ميوت مؤقت") };
        if (level >= MEMBER_PUNISHMENTS.fWarn.level) return { role: MEMBER_PUNISHMENTS.fWarn.name, roleId: MEMBER_PUNISHMENTS.fWarn.id, name: L("Final warning", "إنذار نهائي") };
        if (level >= MEMBER_PUNISHMENTS.warn.level) return { role: MEMBER_PUNISHMENTS.warn.name, roleId: MEMBER_PUNISHMENTS.warn.id, name: L("Warning", "تحذير") };
        return { role: null, roleId: null, name: L("Clean", "نظيف") };
    }
}
