/**
 * The deleted-messages page (robtic.org/discord/deleted/<id>): what a bulk delete removed, in the ticket transcript
 * viewer's message format. The field names mirror the Tickets repo's `libs/shared/src/transcript.ts`
 * (TranscriptMessageView and friends) and robtic-discord's `DeletedMessagesDoc`: keep the three identical.
 */

export interface TranscriptUser { id: string; username: string | null; displayName: string | null; avatarUrl: string | null; bot: boolean }

export interface AttachmentSnapshot {
    id: string; url: string; proxyUrl: string | null; filename: string; contentType: string | null; size: number;
    width: number | null; height: number | null; durationSeconds: number | null; spoiler: boolean; description: string | null;
    isImage: boolean; isVoiceMessage?: boolean; waveform?: string | null;
}

export interface EmbedSummary {
    type: string | null; title: string | null; url: string | null; hasImage: boolean; hasThumbnail: boolean; fieldCount: number;
    description?: string | null; color?: number | null; timestamp?: string | null;
    author?: { name: string; url: string | null; iconUrl: string | null } | null;
    footer?: { text: string; iconUrl: string | null } | null;
    imageUrl?: string | null; thumbnailUrl?: string | null;
    fields?: { name: string; value: string; inline: boolean }[];
}

export type ComponentSnapshotType = "container" | "text" | "section" | "separator" | "actionRow" | "button" | "select" | "thumbnail" | "gallery" | "file";

export interface ComponentSnapshot {
    type: ComponentSnapshotType; content?: string; accentColor?: number | null; spoiler?: boolean; label?: string | null; style?: number | null;
    url?: string | null; emoji?: string | null; disabled?: boolean; mediaUrls?: string[]; divider?: boolean;
    children?: ComponentSnapshot[]; accessory?: ComponentSnapshot | null;
}

export interface StickerSnapshot { id: string; name: string; formatType?: number | null }
export interface ReactionEmoji { id: string | null; name: string; animated: boolean }

export interface TranscriptMessageView {
    messageId: string;
    authorId: string | null;
    content: string | null;
    createdAt: string | null;
    editedAt: string | null;
    deleted: boolean;
    deletedAt: string | null;
    revision: number;
    referenceMessageId: string | null;
    isBot: boolean;
    isSystem: boolean;
    mentions: { users: string[]; roles: string[]; channels: string[]; everyone: boolean };
    embeds: EmbedSummary[];
    components?: ComponentSnapshot[];
    stickers: StickerSnapshot[];
    reactions?: { emoji: ReactionEmoji; userIds: string[] }[];
    attachments: AttachmentSnapshot[];
    incompleteFields: string[];
    editHistory: { at: string | null; before: string | null; after: string | null }[];
}

/** A message copy in Redis: the viewer's fields plus who wrote it. */
export interface SavedMessage extends TranscriptMessageView { author: TranscriptUser | null }

export const DELETED_FORMAT = "robtic.deleted.v1";

export interface DeletedMessagesDoc {
    format: typeof DELETED_FORMAT;
    id: string;
    generatedAt: string;
    guild: { id: string; name: string | null; iconUrl: string | null };
    channel: { id: string; name: string | null };
    /** Messages the purge removed (Discord's count). */
    count: number;
    /** Of those, how many the bot had no copy of, and their ids (at most 100). */
    missing: number;
    missingIds?: string[];
    /** Trimmed to fit (edit history, reactions or long text cut). */
    truncated?: boolean;
    /** Internal (bot → worker): every deleted id the worker looks up in the copies. Removed before saving. */
    ids?: string[];
    users: Record<string, TranscriptUser>;
    /** Oldest first. */
    messages: TranscriptMessageView[];
    /** Filled when saved, from the event: who purged, and when. */
    by?: { id: string; name: string } | null;
    at?: string;
}

export interface DeletedAuthor { id: string; name: string; count: number }

/* ---------------------------------------------------------------- message copies (robtic_audit.message_copies) */

/** What the bot sends down the `msg:copies` stream; the worker applies it to the copy in MongoDB. */
export type CopyOp =
    | { op: "save"; guildId: string; channelId: string; msg: SavedMessage }
    | { op: "edit"; channelId: string; messageId: string; msg: SavedMessage }
    | { op: "react"; channelId: string; messageId: string; emoji: ReactionEmoji; userId: string; added: boolean }
    | { op: "unreact"; channelId: string; messageId: string; emoji: ReactionEmoji | null }
    | { op: "delete"; channelId: string; messageIds: string[] };

/** One saved message in MongoDB: `_id` is `<channel>:<message>`, gone 3 days after it was sent. */
export interface CopyDoc { _id: string; guildId: string; channelId: string; expiresAt: Date; msg: SavedMessage }

/** Who lost messages in a purge, worked out by the worker from the copies (`audit:pa:<pageId>` in Redis). */
export interface PageAuthors { authors: DeletedAuthor[]; missing: number; count: number }
