import { EmbedBuilder } from "discord.js";
import type { FeatureSubcommandHandler } from "@typings/feature";
import { COLORS, POINT_HISTORY_PAGE_SIZE, POINT_MESSAGES } from "@constants";
import { PointHistoryRepository } from "@database/repositories";

import { L, bilingual } from "@utils";
const SOURCE_LABEL = bilingual<Record<string, string>>({
    message: "<:message:1578748878294089808> messages",
    combo: "<:replay:1578748909465903195> combo",
    streak: "🔥 streak",
    voice: "🎙️ voice",
    admin: "<:configuration:1578748693060915270> admin",
    conversion: "<:new:1578748885981995090> converted",
}, {
    message: "<:message:1578748878294089808> الرسائل",
    combo: "<:replay:1578748909465903195> الكومبو",
    streak: "🔥 الستريك",
    voice: "🎙️ الصوت",
    admin: "<:configuration:1578748693060915270> الإدارة",
    conversion: "<:new:1578748885981995090> تحويل",
});

export const history: FeatureSubcommandHandler = async (interaction, _client) => {
    const guildId = interaction.guildId!;
    const [rows, totals] = await Promise.all([
        PointHistoryRepository.recent(guildId, interaction.user.id, POINT_HISTORY_PAGE_SIZE),
        PointHistoryRepository.totals(guildId, interaction.user.id),
    ]);

    if (!rows.length) {
        await interaction.editReply({ content: POINT_MESSAGES.noHistory });
        return;
    }

    const lines = rows.map(row => {
        const sign = row.amount > 0 ? "+" : "";
        const when = `<t:${Math.floor(row.createdAt.getTime() / 1000)}:R>`;
        return `\`${sign}${row.amount}\` ${SOURCE_LABEL[row.source] ?? row.source}${row.detail ? ` — ${row.detail}` : ""} · ${when}`;
    });

    await interaction.editReply({
        embeds: [new EmbedBuilder()
            .setTitle(L("🎯 Your recent points", "🎯 نقاطك الأخيرة"))
            .setColor(COLORS.info)
            .setDescription(lines.join("\n"))
            .setFooter({ text: L(`Earned ${totals.earned} · spent ${totals.spent} · converted ${totals.converted}`, `مكتسبة ${totals.earned} · مصروفة ${totals.spent} · محولة ${totals.converted}`) })],
    });
};
