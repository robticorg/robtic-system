import { defineFeature } from "@typings/feature";

/**
 * TEMP — competition bot. Delete this whole folder when the competition is over: see ./README.md.
 *
 * `/create bot token:` registers a separate bot account that the main bot runs (like music bots).
 * That bot has prefix commands only: `!register`, `!start`, `!end`, `!dm`, `!check`, … `modalOnly`
 * keeps `/create` off the prefix path, so a token is never typed into a channel.
 */
export const competitionFeature = defineFeature({
    key: "competition",
    description: "TEMP competition bot: /create bot token:",
    activation: "default-on",
    commands: [],
    events: ["clientReady"],
});
