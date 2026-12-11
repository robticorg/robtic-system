import { Events } from "discord.js";
import type { EventConfig } from "@typings/event";
import type { BotClient } from "@core/bot-client";
import { onShortcutMessage } from "./functions/on-shortcut-message";
import { reportOrphanShortcuts } from "./functions/report-orphan-shortcuts";
import { watchShortcutChanges } from "./functions/watch-shortcut-changes";

export default [
    {
        name: Events.MessageCreate,
        execute: (message, client) => onShortcutMessage(message, client as BotClient),
    } satisfies EventConfig<Events.MessageCreate>,

    {
        name: Events.ClientReady,
        once: true,
        execute: async client => {
            await watchShortcutChanges();
            await reportOrphanShortcuts(client as BotClient);
        },
    } satisfies EventConfig<Events.ClientReady>,
];
