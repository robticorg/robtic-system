import { MessageFlags, type ButtonInteraction } from "discord.js";
import type { ComponentHandler } from "@typings/command";
import { L } from "@utils";
import { aiClient } from "@bot/features/ai/client";
import { leftLine, limitLine, serverUsageLine } from "@bot/features/ai/reply";

/**
 * The usage button under a Robtic AI answer, answered privately to whoever presses it.
 * Chatbot: their own answers left today. Agent: how much of the server's shared allowance is used.
 */
const aiLeft: ComponentHandler<ButtonInteraction> = {
    customId: /^ai_left_(agent|fun)_\d+$/,

    async run(interaction: ButtonInteraction) {
        if (!interaction.inGuild()) return;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const mode = interaction.customId.startsWith("ai_left_fun_") ? "fun" : "agent";
        const roles = interaction.member?.roles;
        const roleIds = roles && "cache" in roles ? [...roles.cache.keys()] : Array.isArray(roles) ? roles : [];
        const c = await aiClient.check({ mode, guildId: interaction.guildId, userId: interaction.user.id, roleIds }).catch(() => null);
        if (!c || c.code === "off") return void interaction.editReply({ content: L("Robtic AI isn’t on in this server.", "ذكاء Robtic غير مفعّل في هذا السيرفر.") });
        if (c.code === "role") return void interaction.editReply({ content: L("You can’t ask Robtic AI here.", "لا يمكنك سؤال ذكاء Robtic هنا.") });
        if (c.code === "limit") return void interaction.editReply({ content: limitLine(c, mode) });
        await interaction.editReply({ content: mode === "fun" ? leftLine(c.left ?? 0, c.moreAt) : serverUsageLine(c.usedPct ?? 0) });
    },
};

export default aiLeft;
