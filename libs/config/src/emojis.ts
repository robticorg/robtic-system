import { getEmojiOverride } from "../../shared/src/remote-config";
import { currentGuildId } from "../../utils/src/lang-context";

/**
 * The bot's emojis. Each key is a slot the admin console can fill (admin.robtic.org → Discord → Emojis); an empty slot
 * uses the default here. The slot list in robtic-discord (libs/shared/src/emojis.ts) must name the same keys.
 */
const DEFAULT_EMOJIS = {
    top_rank: "#️⃣",
    top_text: "<:message:1578748878294089808>",
    top_voice: "🎙️",
    top_board: "🏆",
    top_prev: "",
    top_next: "",
    roles_search: "<:search:1578748919905787965>",
    roles_filter: "<:filter:1578748726699233300>",
    lock: "<:padlock:1578748892571508776>",
    info: "<:shieldinfo:1578749036737986591>",
    dots: "<:minidot:1482015855305949375>",
    share: "<:share:1578749032631902239>",
    youtube: "<:youtube:1482084777770352681>",
    leftArrow: "<:forward:1480426683570983014>",
    user: "<:user:1578741538035339264>",
    manager: "",
    suggestion: "",
    gear: "<:setting:1578749030282821693>",
    "robtic-reading": "<:2reading:1479437373854187642>",
    scan: "<:scan:1578748918248767618>",
    status: "<:status:1487417362754961459>",
    trophy: "<:trophy:1487417837952696370>",
    computer: "<:webdevelopment:1482103003468136518>",
    note: "<:note:1487418535256002710>",
    eyes: "<:view:1578749096066551858>",
    down: "<:down:1480426699878567998>",
    add: "<:add:1578748503923101699>",
} as const;

export type EmojiKey = keyof typeof DEFAULT_EMOJIS;

/** How a server's own emojis are found (set by the server cache in @core/style/accent, which loads them). */
let guildLookup: ((guildId: string, key: string) => string | undefined) | null = null;
export const setGuildEmojiLookup = (fn: typeof guildLookup): void => { guildLookup = fn; };

/** The emoji for a slot: the current server's own (dashboard), else the admin console's, else the default. */
export function emoji(key: EmojiKey): string {
    const guildId = currentGuildId();
    return (guildId ? guildLookup?.(guildId, key) : undefined) ?? getEmojiOverride(key) ?? DEFAULT_EMOJIS[key];
}

/**
 * The same emojis under the old name. Every read goes through `emoji()`, so existing code picks up the admin console's
 * choices without changing.
 */
export const BRANCH_EMOJIS: Readonly<Record<EmojiKey, string>> = new Proxy(DEFAULT_EMOJIS, {
    get: (target, key) => (typeof key === "string" && key in target ? emoji(key as EmojiKey) : Reflect.get(target, key)),
});

/** A button can only take a custom emoji as an id: `<:name:id>` → { id, name, animated }; a plain emoji passes as is. */
export function buttonEmoji(value: string): { id?: string; name?: string; animated?: boolean } | undefined {
    if (!value) return undefined;
    const m = /^<(a?):(\w{2,32}):(\d{15,22})>$/.exec(value);
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : { name: value };
}
