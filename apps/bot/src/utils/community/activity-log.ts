import { EmbedBuilder, type Client, type TextChannel } from "discord.js";
import { Logger } from "@logger";
import { ACTIVITY_LOG_KEY_MAP, COLORS, COMMUNITY_MESSAGES, type ActivityLogChannel } from "@constants";
import { getLogChannel } from "@bot/utils/server-log";
import { L } from "@utils";

const CTX = "activity:log";

export async function logToChannel(
    client: Client,
    type: ActivityLogChannel,
    embed: EmbedBuilder,
    /** The server the activity happened in (its own log channel wins over the shared one). */
    guildId?: string | null,
): Promise<void> {
    try {
        const channel = await getLogChannel(client, ACTIVITY_LOG_KEY_MAP[type], guildId) as TextChannel | null;
        if (!channel) return;
        await channel.send({ embeds: [embed] });
    } catch (err) {
        Logger.debug(`Failed to send activity log (${type}): ${err}`, CTX);
    }
}

export function xpGainEmbed(username: string, userId: string, xp: number, leveledUp: boolean, newLevel: number): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setColor(leveledUp ? COLORS.success : COLORS.activity)
        .setTitle(leveledUp ? COMMUNITY_MESSAGES.levelUpTitle : COMMUNITY_MESSAGES.xpGainedTitle)
        .addFields(
            { name: L("User", "العضو"), value: `<@${userId}>`, inline: true },
            { name: L("XP", "الخبرة"), value: `+${xp}`, inline: true },
            { name: L("Level", "المستوى"), value: `${newLevel}`, inline: true },
        )
        .setTimestamp();

    if (leveledUp) {
        embed.setDescription(COMMUNITY_MESSAGES.levelUpDescription(username, newLevel));
    }

    return embed;
}

type Levels = { messageLevel: number; voiceLevel: number };

export function decayEmbed(
    userId: string,
    loss: { messageLoss: number; voiceLoss: number },
    levelDown: boolean,
    before: Levels,
    after: Levels,
): EmbedBuilder {
    const level = (from: number, to: number) => (from !== to ? `${from} → ${to}` : `${to}`);

    return new EmbedBuilder()
        .setColor(levelDown ? COLORS.error : COLORS.warning)
        .setTitle(levelDown ? COMMUNITY_MESSAGES.levelDownDecayTitle : COMMUNITY_MESSAGES.xpDecayTitle)
        .addFields(
            { name: L("User", "العضو"), value: `<@${userId}>`, inline: true },
            { name: L("<:message:1578748878294089808> Message XP lost", "<:message:1578748878294089808> خبرة رسائل مفقودة"), value: `-${loss.messageLoss}`, inline: true },
            { name: L("🎙️ Voice XP lost", "🎙️ خبرة صوت مفقودة"), value: `-${loss.voiceLoss}`, inline: true },
            { name: L("Message level", "مستوى الرسائل"), value: level(before.messageLevel, after.messageLevel), inline: true },
            { name: L("Voice level", "مستوى الصوت"), value: level(before.voiceLevel, after.voiceLevel), inline: true },
        )
        .setTimestamp();
}
