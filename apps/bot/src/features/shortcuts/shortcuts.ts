import { defineFeature } from "@typings/feature";

/**
 * Custom message triggers: type a phrase, run a command.
 *
 * `default-on` because nothing happens until a guild adds one — the listener finds no triggers and
 * returns without a query.
 */
export const shortcutsFeature = defineFeature({
    key: "shortcuts",
    description: "Custom message triggers",
    activation: "default-on",
    commands: [],
    events: ["messageCreate", "clientReady"],
});
