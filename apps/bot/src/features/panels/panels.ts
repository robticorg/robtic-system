import { defineFeature } from "@typings/feature";

/**
 * Reusable message panels — rules, activity-system pickers, project boards — defined in
 * `definitions/` and posted into a channel with `/panels send`.
 *
 * `default-on`: the command does nothing until someone sends a panel, and the definitions are
 * static, so there is nothing to consent to.
 */
export const panelsFeature = defineFeature({
    key: "panels",
    description: "Reusable message panels",
    activation: "default-on",
    commands: [],
    components: ["panel"],
});
