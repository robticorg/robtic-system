import { MessageFlags, type ButtonInteraction } from "discord.js";
import type { BotClient } from "@core/bot-client";
import type { ComponentHandler } from "@typings/command";
import type { FeatureComponentIndex } from "@typings/feature";
import { getRedis, isRedisConfigured } from "@queue";
import { L } from "@utils";
import { DETAILS_PREFIX, detailsReply } from "./designs";
import { recallAuditEvent, withPageAuthors } from "./details-store";
import { guildNames } from "./poster";

/** A log message's Details button: the full change list, only for the person who clicked. */
const detailsHandler: ComponentHandler<ButtonInteraction> = {
    customId: new RegExp(`^${DETAILS_PREFIX.replace(/[:]/g, "\\:")}`),
    async run(interaction: ButtonInteraction, client: BotClient) {
        const id = interaction.customId.slice(DETAILS_PREFIX.length);
        const saved = isRedisConfigured() ? await recallAuditEvent(getRedis(), id).catch(() => null) : null;
        const e = saved ? await withPageAuthors(getRedis(), saved) : null;
        if (!e || e.guildId !== interaction.guildId) {
            return interaction.reply({ content: L("These details are no longer available.", "التفاصيل ما عادت متوفرة."), flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({ ...detailsReply(e, guildNames(client, e.guildId)), flags: MessageFlags.Ephemeral } as never);
    },
};

export default {
    feature: "logging",
    handlers: [detailsHandler],
} satisfies FeatureComponentIndex;
