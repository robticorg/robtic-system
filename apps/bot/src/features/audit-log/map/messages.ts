import type { AuditPart } from "../correlator";
import type { DeletedAuthor, DeletedMessagesDoc } from "@typings/deleted-messages";
import { actorOf, part, target, type UserLike } from "./common";

/** The message fields read here (discord.js Message or PartialMessage). Text is null when the bot never had it. */
export interface MessageLike {
    id: string;
    guildId: string | null;
    channelId: string;
    partial: boolean;
    content: string | null;
    author: UserLike | null;
    attachments: Map<string, { url: string; name?: string | null }> | null;
    poll?: { resultsFinalized?: boolean; question?: { text?: string | null } } | null;
}

const textOf = (m: MessageLike) => (m.partial ? null : m.content ?? null);
const filesOf = (m: MessageLike) => (m.attachments ? [...m.attachments.values()].map((a) => a.url) : []);

/**
 * A deleted message. Paired with its audit entry on channel + author (Discord's entry targets the author), so a
 * moderator's delete gets "deleted by". Without an entry the deleter is unknown (actor null): it may be a self-delete, or
 * a repeat delete Discord folded into an older entry. The author is in `extra`. A message the bot never had (no author)
 * pairs on the channel alone.
 */
export function messageDeletePart(m: MessageLike): AuditPart | null {
    if (!m.guildId) return null;
    if (m.author?.bot) return null; // the bot's own and other bots' messages would flood the log
    const authorId = m.author?.id ?? null;
    return part(m.guildId, "message_delete", target("message", m.id), {
        channelId: m.channelId,
        extra: { content: textOf(m), attachments: filesOf(m), authorId, authorName: m.author?.username ?? null },
        matchKey: `${m.guildId}:message_delete:${m.channelId}:${authorId ?? "-"}`,
        ...(authorId ? {} : { fallbackKey: `${m.guildId}:message_delete:${m.channelId}` }),
    });
}

/**
 * A bulk delete: the deleted messages as a page (robtic.org/discord/deleted/<id>, saved by the worker in its own
 * collection), and who lost how many. The page is the only part of `extra` the 8 KB cap leaves alone.
 */
export function bulkDeletePart(guildId: string, channelId: string, page: DeletedMessagesDoc | null, authors: DeletedAuthor[], count = page?.count ?? 0): AuditPart {
    // No page (Logging off): only how many went.
    if (!page) return part(guildId, "message_bulk_delete", target("channel", channelId), { channelId, extra: { count } });
    return part(guildId, "message_bulk_delete", target("channel", channelId, page.channel.name), {
        channelId,
        extra: { count, missing: page.missing, pageId: page.id, authors: authors.slice(0, 100), page },
    });
}

/** An edit (text before → after) or a poll that just ended. Null for embeds loading and other non-edits. */
export function messageUpdatePart(before: MessageLike, after: MessageLike): AuditPart | null {
    if (!after.guildId || after.author?.bot) return null;
    if (!before.poll?.resultsFinalized && after.poll?.resultsFinalized) {
        return part(after.guildId, "poll_end", target("message", after.id, after.poll.question?.text ?? null), { channelId: after.channelId, actor: actorOf(after.author) });
    }
    const was = textOf(before);
    const now = textOf(after);
    if (now === null || was === now) return null;
    return part(after.guildId, "message_update", target("message", after.id), {
        actor: actorOf(after.author),
        channelId: after.channelId,
        changes: [{ key: "content", before: was, after: now }],
        extra: { content: now, before: was, authorId: after.author?.id ?? null },
    });
}
