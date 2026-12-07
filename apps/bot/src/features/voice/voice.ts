import { defineFeature } from "@typings/feature";

/**
 * Voice activity: XP and Points for time spent actually participating in voice.
 *
 * Feeds the existing level system rather than a parallel one — a level is a level however it was
 * earned. `opt-in`, because it rewards members automatically and starts tracking who was in which
 * channel and for how long, which a server should choose rather than inherit.
 */
export const voiceFeature = defineFeature({
    key: "voice",
    description: "Voice activity XP and time tracking",
    activation: "opt-in",
    commands: [],
    events: ["voiceStateUpdate", "clientReady"],
});
