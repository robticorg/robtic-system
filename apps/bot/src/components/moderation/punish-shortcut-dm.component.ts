import { ButtonInteraction, MessageFlags } from "discord.js";
import type { BotClient } from "@core/bot-client";
import { PunishRequestRepository } from "@database/repositories";
import { L, errorText } from "@utils";
import { buildProofModal } from "../../utils/moderation/punish-flow";

/** "Submit proof" in a moderator's DMs (prefix commands can't open a form): opens the proof form for the request. */
export default {
    customId: /^punish_shortcut:[a-f0-9]{24}$/,

    async run(interaction: ButtonInteraction, _client: BotClient) {
        const requestId = interaction.customId.slice("punish_shortcut:".length);
        const request = await PunishRequestRepository.get(requestId);
        if (!request || request.status !== "proof") {
            await interaction.reply({ content: errorText(L("This was already used, or has expired.", "هذا مستخدم من قبل أو انتهت صلاحيته.")), flags: MessageFlags.Ephemeral });
            return;
        }
        await interaction.showModal(buildProofModal(requestId, request.type));
    },
};
