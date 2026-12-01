import { Events, type DMChannel, type NonThreadGuildBasedChannel } from "discord.js";
import type { EventConfig } from "@typings/event";
import { handleError, BotError } from "@core/handlers";
import { onChannelDeleted, onVoiceState, recoverRooms } from "./functions/rooms";
import { startFixedBoards } from "./functions/fixed-boards";

const CTX = "main/tempvoice";

export default [
    {
        name: Events.VoiceStateUpdate,
        execute: (oldState, newState) => void onVoiceState(oldState, newState).catch((err) => handleError(new BotError(`Temp voice: ${err}`, "EVENT"), CTX)),
    } satisfies EventConfig<Events.VoiceStateUpdate>,

    {
        name: Events.ClientReady,
        once: true,
        execute: (client) => {
            void recoverRooms(client).catch((err) => handleError(new BotError(`Temp voice recovery: ${err}`, "EVENT"), CTX));
            startFixedBoards(client);
        },
    } satisfies EventConfig<Events.ClientReady>,

    {
        name: Events.ChannelDelete,
        execute: (channel: DMChannel | NonThreadGuildBasedChannel) => {
            if ("guild" in channel && channel.guild) void onChannelDeleted(channel.guild, channel.id).catch(() => null);
        },
    } satisfies EventConfig<Events.ChannelDelete>,
];
