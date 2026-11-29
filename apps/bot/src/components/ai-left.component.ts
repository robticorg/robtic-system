import { MessageFlags, type ButtonInteraction } from "discord.js";
import type { ComponentHandler } from "@typings/command";
import { L } from "@utils";
import { aiClient } from "@bot/features/ai/client";
import { leftLine } from "@bot/features/ai/reply";

/** The "💬 N answers left today" button under a Robtic AI answer: tells whoever presses it their own count, privately. */
const aiLeft: ComponentHandler<ButtonInteraction> = {
    customId: /^ai_left_\d+$/,

    async run(interaction: ButtonInteraction) {
        if (!interaction.inGuild()) return;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const roleIds = interaction.member && "cache" in interaction.member.roles ? [...interaction.member.roles.cache.keys()] : (interaction.member?.roles as string[] | undefined) ?? [];
        const c = await aiClient.check({ guildId: interaction.guildId, userId: interaction.user.id, roleIds }).catch(() => null);
        if (!c || c.code === "off") return void interaction.editReply({ content: L("Robtic AI isn’t on in this server.", "ذكاء Robtic غير مفعّل في هذا السيرفر.") });
        if (c.code === "role") return void interaction.editReply({ content: L("You can’t ask Robtic AI here.", "لا يمكنك سؤال ذكاء Robtic هنا.") });
        await interaction.editReply({ content: leftLine(c.left, c.moreAt) });
    },
};

export default aiLeft;
