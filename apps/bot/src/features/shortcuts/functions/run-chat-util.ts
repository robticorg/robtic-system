import type { GuildMember, GuildTextBasedChannel, Message } from "discord.js";
import { ChatUtils } from "@bot/utils/moderation/chat";
import { hasModerationAccess } from "@bot/utils/access";
import { scheduleShortcutCleanup } from "@bot/utils/prefix";
import type { ShortcutDeleteMode } from "@constants";
import { channelToolPermission } from "@bot/commands/guild/admin/moderation/channel-tool";
import { Logger } from "@logger";
import { attribution } from "@bot/features/audit-log/attribution";
import { parseChatUtilArgs, type ChatUtilArgs, type ChatUtilKey } from "./parse-chat-util-args";

const CTX = "shortcuts";

export const CHAT_UTIL_COMMANDS = new Set(Object.keys(ChatUtils));


/**
 * Runs a channel-utility shortcut (lock/unlock/hide/show/slowmode/clear).
 *
 * Each utility is also a slash command of the same name (/lock, /clear…), so the shortcut is gated on that command's
 * access (hasModerationAccess): one /command-access grant or dashboard setting covers both, on top of whatever role
 * restriction the shortcut itself carries.
 *
 * Arguments are parsed before anything is checked or done. Returning false means "this message was
 * not an invocation": the caller says nothing, because a member who wrote a sentence beginning with
 * a one-letter trigger did not ask for a channel utility and should not be told about one.
 */
export async function runChatUtilShortcut(
    message: Message,
    member: GuildMember,
    command: string,
    args: string,
    deleteMode: ShortcutDeleteMode,
): Promise<boolean> {
    const key = command as ChatUtilKey;
    const invokedIn = message.channel as GuildTextBasedChannel;

    const parsed = await parseChatUtilArgs(key, args, invokedIn, message.guild!);
    if (!parsed) return false;

    if (!(await hasModerationAccess(member, key, channelToolPermission(key)))) return false;

    try {
        // The bot does the purge; the log credits the member (Discord's audit entry names the bot).
        if (key === "clear") attribution.record({ guildId: message.guild!.id, userId: member.id, userName: member.user.globalName || member.user.username, command: "clear", targets: [parsed.channel.id], channelId: parsed.channel.id, at: Date.now() });
        const result = await execute(key, parsed, message);
        if (!result) return false;

        const clearedHere = key === "clear" && parsed.channel.id === invokedIn.id;
        const notice = clearedHere
            ? await invokedIn.send({ content: result })
            : await message.reply({ content: result });

        scheduleShortcutCleanup(message, notice, deleteMode);
        return true;
    } catch (error) {
        Logger.error(`Chat-utility shortcut "${command}" failed: ${error}`, CTX);
        return false;
    }
}

function execute(key: ChatUtilKey, args: ChatUtilArgs, message: Message): Promise<string | null> {
    if (key === "slowmode") return ChatUtils.slowmode(args.channel, args.duration);
    if (key === "clear") return ChatUtils.clear(args.channel, args.amount);
    return ChatUtils[key](args.channel, message.guild!);
}
