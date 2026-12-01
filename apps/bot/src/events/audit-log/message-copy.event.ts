import { Events, type Message, type MessageReaction, type PartialMessage, type PartialMessageReaction, type PartialUser, type User } from "discord.js";
import type { EventConfig } from "@typings/event";
import { isRedisConfigured } from "@queue";
import { isFeatureEnabled } from "@core/features";
import { toSavedMessage, type CopyMessageLike } from "@bot/features/audit-log/message-copy";
import { sendCopy } from "@bot/features/audit-log/copies";

/**
 * Keeps the bulk delete log's message copies current: a new message is copied, an edit or a reaction changes the copy,
 * a single delete drops it. Only people's messages in servers with Logging on. Each event only sends an op down the
 * `msg:copies` stream; the worker writes MongoDB, so nothing here waits on the database.
 */

const quiet = (p: Promise<unknown>) => void p.catch(() => {});

async function logging(guildId: string | null): Promise<boolean> {
    if (!guildId || !isRedisConfigured()) return false;
    return isFeatureEnabled(guildId, "logging").catch(() => false);
}

const emojiOf = (r: MessageReaction | PartialMessageReaction) => (r.emoji.name ? { id: r.emoji.id ?? null, name: r.emoji.name, animated: Boolean(r.emoji.animated) } : null);

function onReaction(added: boolean) {
    return (reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser) => quiet((async () => {
        const m = reaction.message;
        const emoji = emojiOf(reaction);
        if (!emoji || !(await logging(m.guildId))) return;
        sendCopy({ op: "react", channelId: m.channelId, messageId: m.id, emoji, userId: user.id, added });
    })());
}

export default [
    {
        name: Events.MessageCreate,
        execute: (message: Message) => quiet((async () => {
            if (message.author?.bot || !(await logging(message.guildId))) return;
            sendCopy({ op: "save", guildId: message.guildId!, channelId: message.channelId, msg: toSavedMessage(message as unknown as CopyMessageLike) });
        })()),
    } satisfies EventConfig<Events.MessageCreate>,
    {
        name: Events.MessageUpdate,
        execute: (_before: Message | PartialMessage, after: Message) => quiet((async () => {
            if (after.partial || after.author?.bot || !(await logging(after.guildId))) return;
            sendCopy({ op: "edit", channelId: after.channelId, messageId: after.id, msg: toSavedMessage(after as unknown as CopyMessageLike) });
        })()),
    } satisfies EventConfig<Events.MessageUpdate>,
    { name: Events.MessageReactionAdd, execute: onReaction(true) } satisfies EventConfig<Events.MessageReactionAdd>,
    { name: Events.MessageReactionRemove, execute: onReaction(false) } satisfies EventConfig<Events.MessageReactionRemove>,
    {
        name: Events.MessageReactionRemoveAll,
        execute: (m: Message | PartialMessage) => quiet((async () => {
            if (await logging(m.guildId)) sendCopy({ op: "unreact", channelId: m.channelId, messageId: m.id, emoji: null });
        })()),
    } satisfies EventConfig<Events.MessageReactionRemoveAll>,
    {
        name: Events.MessageReactionRemoveEmoji,
        execute: (r: MessageReaction | PartialMessageReaction) => quiet((async () => {
            const emoji = emojiOf(r);
            if (emoji && (await logging(r.message.guildId))) sendCopy({ op: "unreact", channelId: r.message.channelId, messageId: r.message.id, emoji });
        })()),
    } satisfies EventConfig<Events.MessageReactionRemoveEmoji>,
    {
        // A single delete is logged as before (message_delete); the copy is not needed any more.
        name: Events.MessageDelete,
        execute: (m: Message | PartialMessage) => { if (m.guildId && isRedisConfigured()) sendCopy({ op: "delete", channelId: m.channelId, messageIds: [m.id] }); },
    } satisfies EventConfig<Events.MessageDelete>,
];
