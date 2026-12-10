import type { MessageCreateOptions } from "discord.js";
import { DesignFiles, designBlocks, designEmbed, type AnnounceDesign } from "@bot/utils/announce-design";
import { boardLayout, TV_ACTION_NAME, type TvAction, type TvControls } from "@constants/temp-voice";

// The board: the message owners manage their room from. Its look is the server's (Robtic Voice → Temp voice → Board,
// Embed or Components), drawn the way the dashboard draws panels (robtic-discord libs/server/src/real/panel-render.ts);
// its one interactive part, the room controls, becomes buttons `tv:<action>` and one menu `tv:menu`.

export const TV_PREFIX = "tv:";
const IS_COMPONENTS_V2 = 1 << 15;
const STYLE = { primary: 1, secondary: 2, success: 3, danger: 4, link: 5 } as const;

type Json = Record<string, unknown>;

export function emojiOf(text: string): { id?: string; name?: string; animated?: boolean } | undefined {
    const t = text.trim();
    if (!t) return undefined;
    const custom = /^<(a?):(\w{2,32}):(\d{15,22})>$/.exec(t);
    if (custom) return { id: custom[3], name: custom[2], animated: custom[1] === "a" };
    return { name: t };
}

/** The room controls: rows of buttons, then one menu with the controls placed in it. */
export function controlRows(c: TvControls, hub: { music: boolean }): Json[] {
    const l = boardLayout(c, hub);
    const label = (a: TvAction) => c.items[a].label.trim();
    const rows: Json[] = l.rows.map((r) => ({
        type: 1,
        components: r.map((a) => {
            const it = c.items[a];
            const text = label(a) || (it.emoji.trim() ? "" : TV_ACTION_NAME[a]);
            return { type: 2, style: STYLE[it.style] ?? 2, custom_id: `${TV_PREFIX}${a}`, ...(text ? { label: text.slice(0, 80) } : {}), ...(emojiOf(it.emoji) ? { emoji: emojiOf(it.emoji) } : {}) };
        }),
    }));
    if (l.menu.length) {
        rows.push({
            type: 1,
            components: [{
                type: 3,
                custom_id: `${TV_PREFIX}menu`,
                placeholder: c.placeholder.trim().slice(0, 150) || undefined,
                options: l.menu.map((a) => {
                    const it = c.items[a];
                    return { label: (label(a) || TV_ACTION_NAME[a]).slice(0, 100), value: a, ...(it.description.trim() ? { description: it.description.trim().slice(0, 100) } : {}), ...(emojiOf(it.emoji) ? { emoji: emojiOf(it.emoji) } : {}) };
                }),
            }],
        });
    }
    return rows;
}

/**
 * The board as a message for one hub (`music` hides Bring music when the hub doesn't allow it). With no look saved
 * yet, a plain embed with the controls.
 */
export function boardMessage(look: Json, controls: TvControls, hub: { music: boolean }): MessageCreateOptions {
    const files = new DesignFiles("board");
    const rows = () => controlRows(controls, hub);
    const same = (t: string) => t;
    if (look.format === "components" && Array.isArray(look.blocks)) {
        // Only the room controls are interactive on a board: no link buttons; the `music` block is where they go.
        const components = designBlocks(look.blocks as never, same, files, { linkButtons: false, custom: b => (b.type === "music" ? rows() : undefined) });
        // A board saved without the controls block still gets them.
        if (!JSON.stringify(look.blocks).includes('"music"')) components.push(...rows());
        return { flags: IS_COMPONENTS_V2, components, files: files.list, allowedMentions: { parse: [] } } as unknown as MessageCreateOptions;
    }
    const embed = designEmbed((look.embed ?? { title: "🎧 Your room", description: "Use the buttons below to manage your voice room.", color: "#8b5cf6" }) as NonNullable<AnnounceDesign["embed"]>, same, files);
    return { embeds: [embed], components: rows(), files: files.list, allowedMentions: { parse: [] } } as unknown as MessageCreateOptions;
}

/** A short fingerprint of what a board shows, so a fixed board is edited only when the look or controls changed. */
export function boardSignature(look: Json, controls: TvControls, hub: { music: boolean }): string {
    const text = JSON.stringify([look.format, look.blocks, look.embed, controls, hub.music]);
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}
