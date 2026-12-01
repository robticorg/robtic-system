import { AttachmentBuilder, type MessageCreateOptions } from "discord.js";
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

/** Uploaded pictures (data URLs) go up as attachments the message points at; https links are used as they are. */
class Files {
    readonly list: AttachmentBuilder[] = [];
    url(value: string): string {
        const m = /^data:(image\/(png|jpe?g|gif|webp));base64,(.+)$/s.exec(value);
        if (!m) return value;
        const ext = m[2] === "jpeg" ? "jpg" : m[2]!;
        const name = `board-${this.list.length + 1}.${ext}`;
        this.list.push(new AttachmentBuilder(Buffer.from(m[3]!, "base64"), { name }));
        return `attachment://${name}`;
    }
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

interface Media { url: string; description?: string; spoiler?: boolean }
const media = (m: Media, files: Files) => ({ media: { url: files.url(m.url) }, ...(m.description?.trim() ? { description: m.description.trim() } : {}), spoiler: Boolean(m.spoiler) });

/** Components V2 blocks. Only the controls are interactive on a board; any other button or menu is left out. */
function blocksJson(blocks: readonly Json[], controls: () => Json[], files: Files): Json[] {
    return blocks.flatMap((b): Json[] => {
        switch (b.type) {
            case "text": return typeof b.content === "string" && b.content.trim() ? [{ type: 10, content: b.content }] : [];
            case "section": {
                const texts = (Array.isArray(b.texts) ? b.texts : []).filter((t): t is string => typeof t === "string" && t.trim().length > 0);
                const acc = b.accessory as { kind?: string; media?: Media } | undefined;
                if (!texts.length) return [];
                if (acc?.kind === "thumbnail" && acc.media?.url) return [{ type: 9, components: texts.map((t) => ({ type: 10, content: t })), accessory: { type: 11, ...media(acc.media, files) } }];
                return texts.map((t) => ({ type: 10, content: t }));
            }
            case "gallery": {
                const items = (Array.isArray(b.items) ? b.items : []) as Media[];
                return items.length ? [{ type: 12, items: items.filter((m) => m?.url).map((m) => media(m, files)) }] : [];
            }
            case "separator": return [{ type: 14, divider: b.divider !== false, spacing: b.spacing === 2 ? 2 : 1 }];
            case "container": return [{
                type: 17,
                ...(typeof b.accent === "string" && /^#[0-9a-f]{6}$/i.test(b.accent) ? { accent_color: parseInt(b.accent.slice(1), 16) } : {}),
                spoiler: Boolean(b.spoiler),
                components: blocksJson((Array.isArray(b.children) ? b.children : []) as Json[], controls, files),
            }];
            case "music": return controls();
            default: return [];
        }
    });
}

function embedJson(e: Json, files: Files): Json {
    const s = (k: string) => (typeof e[k] === "string" ? (e[k] as string) : "");
    const fields = (Array.isArray(e.fields) ? e.fields : []) as { name?: string; value?: string; inline?: boolean }[];
    return {
        ...(s("title").trim() ? { title: s("title").slice(0, 256) } : {}),
        ...(s("url") ? { url: s("url") } : {}),
        ...(s("description").trim() ? { description: s("description").slice(0, 4096) } : {}),
        ...(/^#[0-9a-f]{6}$/i.test(s("color")) ? { color: parseInt(s("color").slice(1), 16) } : {}),
        ...(s("author").trim() ? { author: { name: s("author").trim().slice(0, 256) } } : {}),
        ...(fields.length ? { fields: fields.filter((f) => f.name && f.value).slice(0, 25).map((f) => ({ name: f.name!, value: f.value!, inline: Boolean(f.inline) })) } : {}),
        ...(s("thumbnail") ? { thumbnail: { url: files.url(s("thumbnail")) } } : {}),
        ...(s("image") ? { image: { url: files.url(s("image")) } } : {}),
        ...(s("footer").trim() ? { footer: { text: s("footer").trim().slice(0, 2048) } } : {}),
    };
}

/**
 * The board as a message for one hub (`music` hides Bring music when the hub doesn't allow it). With no look saved
 * yet, a plain embed with the controls.
 */
export function boardMessage(look: Json, controls: TvControls, hub: { music: boolean }): MessageCreateOptions {
    const files = new Files();
    const rows = () => controlRows(controls, hub);
    if (look.format === "components" && Array.isArray(look.blocks)) {
        const components = blocksJson(look.blocks as Json[], rows, files);
        // A board saved without the controls block still gets them.
        if (!JSON.stringify(look.blocks).includes('"music"')) components.push(...rows());
        return { flags: IS_COMPONENTS_V2, components, files: files.list, allowedMentions: { parse: [] } } as unknown as MessageCreateOptions;
    }
    const embed = embedJson((look.embed ?? { title: "🎧 Your room", description: "Use the buttons below to manage your voice room.", color: "#8b5cf6" }) as Json, files);
    return { embeds: [embed], components: rows(), files: files.list, allowedMentions: { parse: [] } } as unknown as MessageCreateOptions;
}

/** A short fingerprint of what a board shows, so a fixed board is edited only when the look or controls changed. */
export function boardSignature(look: Json, controls: TvControls, hub: { music: boolean }): string {
    const text = JSON.stringify([look.format, look.blocks, look.embed, controls, hub.music]);
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}
