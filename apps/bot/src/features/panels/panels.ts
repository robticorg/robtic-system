import { defineFeature } from "@typings/feature";

/**
 * Message panels: the server's own panels made on the dashboard (Panels page; the bot answers their buttons), and
 * the static Robtic activity-system panel already posted in Robtic's server.
 */
export const panelsFeature = defineFeature({
    key: "panels",
    description: "Reusable message panels",
    activation: "default-on",
    commands: [],
    components: ["panel"],
});
