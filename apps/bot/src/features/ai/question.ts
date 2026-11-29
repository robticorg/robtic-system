import type { Message } from "discord.js";
import { ServerConfigRepository } from "@database/repositories";
import { DEFAULT_PREFIX } from "@constants";
import { aiSettingsFor } from "./settings";
import { aiTrigger, type AiDiscordSettings, type AiMode } from "./trigger";

/**
 * The AI question in this message, when it is one (the AI handler answers it, and the prefix command router leaves it
 * alone). Null for DMs, servers without Robtic AI on, and ordinary messages.
 */
export async function aiQuestionOf(message: Message): Promise<{ question: string; mode: AiMode; settings: AiDiscordSettings } | null> {
    if (!message.inGuild() || !message.client.user) return null;
    const settings = await aiSettingsFor(message.guildId);
    if (!settings) return null;
    const commandPrefix = (await ServerConfigRepository.getPrefix(message.guildId)) ?? DEFAULT_PREFIX;
    const t = aiTrigger(
        {
            content: message.content,
            authorBot: message.author.bot,
            webhookId: message.webhookId,
            channelId: message.channelId,
            parentId: message.channel.isThread() ? message.channel.parentId : null,
            mentionsBot: message.mentions.users.has(message.client.user.id),
            botId: message.client.user.id,
        },
        settings,
        commandPrefix,
    );
    return t ? { question: t.question, mode: t.mode, settings } : null;
}
