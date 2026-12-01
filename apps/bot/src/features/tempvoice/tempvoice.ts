import { defineFeature } from "@typings/feature";

/**
 * Temp voice (Documents/temp_voice.md): members join a hub voice channel and get their own room, moved there at
 * once, which they manage from a board (in the room's chat, or one fixed message per hub). Empty rooms are deleted
 * after the hub's delay. Everything is set on the Robtic Voice dashboard → Temp voice; its on/off switch is this
 * feature's (`tempvoice` in guildfeatures), off until a server turns it on.
 */
export const tempVoiceFeature = defineFeature({
    key: "tempvoice",
    description: "Temp voice rooms: join a hub, get your own room (set up on the Robtic Voice dashboard)",
    activation: "opt-in",
    commands: [],
    events: ["voiceStateUpdate", "clientReady", "channelDelete"],
    components: ["tempvoice"],
});
