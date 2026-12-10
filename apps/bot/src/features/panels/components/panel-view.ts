import { MessageFlags, type ButtonInteraction, type GuildMember } from "discord.js";
import type { ComponentHandler } from "@typings/command";
import type { PanelDefinition } from "@typings/panel";
import { getUserLang } from "@bot/utils/lang";
import { L } from "@utils";
import rules from "../definitions/rules";
import activitySystem from "../definitions/activity-system";

/** The static panels already posted in Robtic's server. A `panel_view_<key>` button answers with its panel. */
const PANELS = new Map<string, PanelDefinition>([rules, activitySystem].map(p => [p.key, p]));

export const panelViewHandler: ComponentHandler<ButtonInteraction> = {
    customId: /^panel_view_.+$/,

    async run(interaction: ButtonInteraction) {
        const panel = PANELS.get(interaction.customId.replace("panel_view_", ""));
        if (!panel) {
            await interaction.reply({ content: L("This panel no longer exists.", "هذي اللوحة ما عادت موجودة."), flags: MessageFlags.Ephemeral });
            return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const member = interaction.member as GuildMember;
        const matched = panel.roles?.find(r => member.roles.cache.has(r.roleId));
        await interaction.editReply({ components: [panel.getContent(await getUserLang(member), matched?.label ?? null)], flags: MessageFlags.IsComponentsV2 });
    },
};
