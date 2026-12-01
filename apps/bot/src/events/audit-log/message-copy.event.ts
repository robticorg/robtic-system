import { Events, type Message, type MessageReaction, type PartialMessage, type PartialMessageReaction, type PartialUser, type User } from "discord.js";
import type { EventConfig } from "@typings/event";
import { getRedis, isRedisConfigured } from "@queue";
import { isFeatureEnabled } from "@core/features";
import { applyReaction, copyKey, saveCopy, toSavedMessage, updateCopy, type CopyMessageLike } from "@bot/features/audit-log/message-copy";

/**
 * Keeps the bulk delete log's message copies current (3 days in Redis): a new message is copied, an edit or a
 * reaction changes the copy, a single delete drops it. Only people's messages in servers with Logging on. Never
 * throws and never waits on anything the event needs: a Redis hiccup only means one copy less.
 */

const quiet = (p: Promise<unknown>) => void p.catch(() => {});

async function wanted(m: { guildId: string | null; author?: { bot: boolean } | null }): Promise<boolean> {
    if (!m.guildId || m.author?.bot || !isRedisConfigured()) return false;
    return isFeatureEnabled(m.guildId, "logging").catch(() => false);
}

const emojiOf = (r: MessageReaction | PartialMessageReaction) => (r.emoji.name ? { id: r.emoji.id ?? null, name: r.emoji.name, animated: Boolean(r.emoji.animated) } : null);

function onReaction(added: boolean) {
    return (reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) => quiet((async () => {
        const m = reaction.message;
        const emoji = emojiOf(reaction);
        if (!emoji || !m.guildId || !isRedisConfigured()) return;
        if (!(await isFeatureEnabled(m.guildId, "logging").catch(() => false))) return;
        await updateCopy(getRedis(), m.channelId, m.id, (s) => applyReaction(s, emoji, user.id, added));
    })());
}

export default [
    {
        name: Events.MessageCreate,
        execute: (message: Message) => quiet((async () => {
            if (!(await wanted(message))) return;
            await saveCopy(getRedis(), toSavedMessage(message as unknown as CopyMessageLike), message.channelId);
        })()),
    } satisfies EventConfig<Events.MessageCreate>,
    {
        name: Events.MessageUpdate,
        execute: (_before: Message | PartialMessage, after: Message) => quiet((async () => {
            if (after.partial || !(await wanted(after))) return;
            const now = toSavedMessage(after as unknown as CopyMessageLike);
            await updateCopy(getRedis(), after.channelId, after.id, (s) => (s.content === now.content
                ? { ...s, embeds: now.embeds, attachments: now.attachments, components: now.components }
                : { ...now, author: now.author ?? s.author, reactions: s.reactions, revision: s.revision + 1, editHistory: [...s.editHistory, { at: now.editedAt, before: s.content, after: now.content }] }));
        })()),
    } satisfies EventConfig<Events.MessageUpdate>,
    { name: Events.MessageReactionAdd, execute: onReaction(true) } satisfies EventConfig<Events.MessageReactionAdd>,
    { name: Events.MessageReactionRemove, execute: onReaction(false) } satisfies EventConfig<Events.MessageReactionRemove>,
    {
        name: Events.MessageReactionRemoveAll,
        execute: (m: Message | PartialMessage) => quiet((async () => {
            if (!m.guildId || !isRedisConfigured()) return;
            await updateCopy(getRedis(), m.channelId, m.id, (s) => ({ ...s, reactions: [] }));
        })()),
    } satisfies EventConfig<Events.MessageReactionRemoveAll>,
    {
        name: Events.MessageReactionRemoveEmoji,
        execute: (r: MessageReaction | PartialMessageReaction) => quiet((async () => {
            const emoji = emojiOf(r);
            if (!emoji || !r.message.guildId || !isRedisConfigured()) return;
            await updateCopy(getRedis(), r.message.channelId, r.message.id, (s) => ({ ...s, reactions: (s.reactions ?? []).filter((x) => (emoji.id ? x.emoji.id !== emoji.id : x.emoji.id || x.emoji.name !== emoji.name)) }));
        })()),
    } satisfies EventConfig<Events.MessageReactionRemoveEmoji>,
    {
        // A single delete is logged as before (message_delete); the copy is not needed any more.
        name: Events.MessageDelete,
        execute: (m: Message | PartialMessage) => { if (m.guildId && isRedisConfigured()) quiet(getRedis().del(copyKey(m.channelId, m.id))); },
    } satisfies EventConfig<Events.MessageDelete>,
];
