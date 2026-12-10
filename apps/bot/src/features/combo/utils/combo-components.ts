import {
    ActionRowBuilder,
    StringSelectMenuBuilder,
} from "discord.js";
import { COMBO_LEADERBOARD_PERIODS, type ComboLeaderboardPeriod, type ComboLeaderboardType } from "@constants";

import { L } from "@utils";
import { LEADERBOARD_PERIOD_LABELS, LEADERBOARD_TYPE_LABELS } from "./combo-embeds";
export type ComboPage = "status" | "statistics" | "history" | "leaderboards" | "records";

/** The same labels the leaderboard embed uses, in the server's language. */
const PERIOD_LABELS = LEADERBOARD_PERIOD_LABELS;
const TYPE_LABELS = LEADERBOARD_TYPE_LABELS;

const COMBO_LEADERBOARD_TYPES: ComboLeaderboardType[] = ["combo", "streak", "partner"];

/** Only the invoking user may operate their own /combo message's components. */
export { verifyInvoker } from "@bot/utils/interaction";

export function buildComboNavRow(invokerId: string): ActionRowBuilder<StringSelectMenuBuilder> {
    const options: { label: string; description: string; value: ComboPage; emoji: string }[] = [
        { label: L("Status", "الحالة"), description: L("Your combo right now", "حالة الكومبو الحالية الخاصة بك"), value: "status", emoji: "🔥" },
        { label: L("Stats", "الإحصائيات"), description: L("Your combo in detail", "إحصائيات مفصلة عن الكومبو"), value: "statistics", emoji: "📊" },
        { label: L("History", "السجل"), description: L("Your past combos", "الكومبوهات السابقة الخاصة بك"), value: "history", emoji: "<:document:1578748701407584460>" },
        { label: L("Leaderboards", "لوحة المتصدرين"), description: L("The server's combo leaderboards", "لوحات متصدري الكومبو في السيرفر"), value: "leaderboards", emoji: "🏆" },
        { label: L("Records", "الأرقام القياسية"), description: L("The server's all-time records", "الأرقام القياسية للسيرفر منذ البداية"), value: "records", emoji: "🏛️" },
    ];

    const menu = new StringSelectMenuBuilder()
        .setCustomId(`combo:nav:${invokerId}`)
        .setPlaceholder(L("Go to…", "التنقل..."))
        .addOptions(options);

    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
}

export function buildComboLeaderboardRows(
    invokerId: string,
    period: ComboLeaderboardPeriod,
    type: ComboLeaderboardType,
): ActionRowBuilder<StringSelectMenuBuilder>[] {
    const periodMenu = new StringSelectMenuBuilder()
        .setCustomId(`combo:lb-period:${invokerId}:${type}`)
        .setPlaceholder(L("Period", "الفترة"))
        .addOptions(COMBO_LEADERBOARD_PERIODS.map(p => ({ label: PERIOD_LABELS[p], value: p, default: p === period })));

    const typeMenu = new StringSelectMenuBuilder()
        .setCustomId(`combo:lb-type:${invokerId}:${period}`)
        .setPlaceholder(L("Leaderboard", "نوع لوحة المتصدرين"))
        .addOptions(COMBO_LEADERBOARD_TYPES.map(t => ({ label: TYPE_LABELS[t], value: t, default: t === type })));

    return [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(periodMenu),
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(typeMenu),
    ];
}

