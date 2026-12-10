import { Note, type INote } from "@database/models/Note";

export class NoteRepository {
    static async create(guildId: string, userId: string, content: string, createdBy: string): Promise<INote> {
        return Note.create({ guildId, userId, content, createdBy });
    }

    /**
     * A member's notes in one server, newest first. Notes written before notes were per server have no `guildId`;
     * they came from Robtic's own servers, so only those (`includeUnscoped`) still show them.
     */
    static async findByUser(guildId: string, userId: string, includeUnscoped = false): Promise<INote[]> {
        const where = includeUnscoped ? { userId, $or: [{ guildId }, { guildId: { $exists: false } }] } : { userId, guildId };
        return Note.find(where).sort({ createdAt: -1 });
    }
}
