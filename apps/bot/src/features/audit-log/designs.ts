import { ButtonStyle, ComponentType, type MessageCreateOptions } from "discord.js";
import { auditEventDef } from "@constants";
import type { AuditCategory, AuditEvent } from "@typings/audit-event";
import { L } from "@utils";
import { designPayload, type AnnounceDesign } from "@bot/utils/announce-design";
import { summarize, channelTypeName, type Names } from "./summary";

/** One colour per category, so a shared log channel still reads at a glance. */
export const AUDIT_COLORS: Record<AuditCategory, string> = {
    channels: "#5865F2", threads: "#4F7CFF", roles: "#EB459E", members: "#57F287", moderation: "#ED4245", messages: "#FEE75C",
    voice: "#3BA55C", invites: "#00A8FC", server: "#99AAB5", expressions: "#F47FFF", events: "#FAA61A", automod: "#ED7B42", tempvoice: "#8B5CF6", other: "#80848E", robtic: "#9B59B6",
};

/** Placeholders every design can use (the dashboard lists the same ones). */
export const AUDIT_PLACEHOLDERS = [
    "{event}", "{summary}", "{details}", "{actor}", "{actor.id}", "{actor.name}", "{target}", "{target.id}", "{target.name}", "{channel}", "{type}",
    "{reason}", "{changes}", "{before}", "{after}", "{time}", "{server}", "{message.content}", "{invite.code}",
] as const;

/** The Details button under a log message (dashboard → Logs → each category). */
export interface DetailsButton { show: boolean; label: string; emoji: string; style: "primary" | "secondary" | "success" | "danger" }
export const DEFAULT_DETAILS_BUTTON: DetailsButton = { show: true, label: "Details", emoji: "", style: "secondary" };
/** The button's custom id: the event's id, so a click can find the event again. */
export const DETAILS_PREFIX = "al:d:";

const MAX_CONTENT = 1500;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const NO_NAMES: Names = { channel: () => null, role: () => null };

/** A mention for what the event happened to (a deleted channel or role can't be mentioned: its name, in bold). */
function targetMention(e: AuditEvent): string {
    const t = e.target;
    if (!t) return "";
    const gone = /_delete$/.test(e.event);
    if (t.type === "member") return `<@${t.id}>`;
    if (t.type === "channel" || t.type === "thread") return gone ? `**#${t.name}**` : `<#${t.id}>`;
    if (t.type === "role") return gone ? `**@${t.name}**` : `<@&${t.id}>`;
    return `**${t.name}**`;
}

/** Every placeholder filled for one event. Mentions never ping (posts use `allowedMentions: { parse: [] }`). */
export function auditPlaceholders(e: AuditEvent, guildName: string, names: Names = NO_NAMES): Record<string, string> {
    const def = auditEventDef(e.event);
    const content = e.extra.content;
    const first = e.changes[0];
    const s = summarize(e, names);
    const type = e.extra.type ?? e.changes.find((c) => c.key === "type")?.after ?? e.changes.find((c) => c.key === "type")?.before;
    const via = e.extra.viaBot && typeof e.extra.command === "string" ? ` · /${e.extra.command}` : "";
    return {
        "{event}": def ? L(def.name, def.nameAr) : e.event,
        "{summary}": s.line + via,
        "{details}": clip(s.details.join("\n"), 1500),
        "{changes}": clip(s.details.join("\n"), 1500),
        "{actor}": e.actor ? `<@${e.actor.id}>` : L("Unknown", "غير معروف"),
        "{actor.id}": e.actor?.id ?? "",
        "{actor.name}": e.actor?.name ?? "",
        "{target}": targetMention(e),
        "{target.id}": e.target?.id ?? "",
        "{target.name}": e.target?.name ?? "",
        "{channel}": e.channelId ? `<#${e.channelId}>` : "",
        "{type}": type === undefined || type === null ? "" : channelTypeName(type),
        "{reason}": e.reason ?? "",
        "{before}": first && first.before !== null && typeof first.before !== "object" ? clip(String(first.before), 500) : "",
        "{after}": first && first.after !== null && typeof first.after !== "object" ? clip(String(first.after), 500) : "",
        "{time}": `<t:${Math.floor(e.at.getTime() / 1000)}:f>`,
        "{server}": guildName,
        "{message.content}": typeof content === "string" ? clip(content, MAX_CONTENT) : content === null ? L("content not available", "المحتوى غير متوفر") : "",
        "{invite.code}": typeof e.extra.code === "string" ? e.extra.code : "",
    };
}

export function fillWith(values: Record<string, string>): (s: string) => string {
    return (s) => s.replace(/\{[a-z.]+\}/gi, (k) => values[k] ?? k);
}

/**
 * The built-in design for a category, as the builder stores it — the dashboard seeds "Customize" with the same: the
 * event as a heading and one clear line (who did what), the reason when there is one. Everything else is behind the
 * Details button.
 */
export function defaultAuditDesign(category: AuditCategory): AnnounceDesign {
    return {
        format: "embed",
        embed: { color: AUDIT_COLORS[category], description: "### {event}\n{summary}", fields: [], footer: "" },
    };
}

const STYLES: Record<DetailsButton["style"], ButtonStyle> = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };

/** The Details button row, or nothing when it's hidden or there's nothing more to show. */
function detailsRow(e: AuditEvent, button: DetailsButton, hasDetails: boolean) {
    if (!button.show || !hasDetails) return [];
    const emoji = button.emoji.trim();
    return [{
        type: ComponentType.ActionRow,
        components: [{
            type: ComponentType.Button, style: STYLES[button.style] ?? ButtonStyle.Secondary,
            custom_id: `${DETAILS_PREFIX}${e._id}`.slice(0, 100), label: clip(button.label.trim() || L("Details", "التفاصيل"), 80),
            ...(emoji ? { emoji: /^\d{15,22}$/.test(emoji) ? { id: emoji } : /^<a?:\w+:(\d+)>$/.test(emoji) ? { id: emoji.match(/(\d+)>$/)![1] } : { name: emoji } } : {}),
        }],
    }];
}

/**
 * The message for one event: a custom design filled as is, or the built-in one (heading, the summary line, the reason).
 * The Details button goes under either when the event has details and the server didn't hide it.
 */
export function renderAuditMessage(
    e: AuditEvent,
    design: AnnounceDesign | null,
    guildName: string,
    opts: { names?: Names; button?: DetailsButton } = {},
): MessageCreateOptions | null {
    const names = opts.names ?? NO_NAMES;
    const values = auditPlaceholders(e, guildName, names);
    const fill = fillWith(values);
    const hasDetails = summarize(e, names).details.length > 0;
    let payload: MessageCreateOptions | null;
    if (design) {
        payload = designPayload(design, fill);
    } else {
        const d = defaultAuditDesign(e.category).embed!;
        const reason = e.reason ? `\n-# ${L("Reason", "السبب")}: ${clip(e.reason, 300)}` : "";
        // A deleted or edited message: its text is what people look for, so a short quote shows right away.
        const text = e.event === "message_delete" || e.event === "message_update" ? e.extra.content : null;
        const quote = typeof text === "string" && text.trim() ? `\n> ${clip(text.replace(/\n+/g, " "), 300)}` : "";
        payload = designPayload({ format: "embed", embed: { ...d, description: fill(d.description ?? "") + quote + reason } }, (s) => s, { parse: [] });
    }
    if (!payload) return null;
    const row = detailsRow(e, opts.button ?? DEFAULT_DETAILS_BUTTON, hasDetails);
    if (!row.length) return payload;
    return { ...payload, components: [...((payload.components as unknown[] | undefined) ?? []), ...row] } as MessageCreateOptions;
}

/** The ephemeral answer to a Details click: the line, then each detail. */
export function detailsReply(e: AuditEvent, names: Names = NO_NAMES): MessageCreateOptions {
    const s = summarize(e, names);
    const def = auditEventDef(e.event);
    const body = [`### ${def ? L(def.name, def.nameAr) : e.event}`, s.line, "", ...s.details.map((d) => (d.includes("\n") ? d : `- ${d}`)), "", `-# <t:${Math.floor(e.at.getTime() / 1000)}:f>`].join("\n");
    const pageId = e.event === "message_bulk_delete" && typeof e.extra.pageId === "string" ? e.extra.pageId : null;
    const link = pageId
        ? [{ type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Link, url: deletedPageUrl(pageId), label: L("Open messages", "فتح الرسائل") }] }]
        : [];
    return { embeds: [{ color: parseInt(AUDIT_COLORS[e.category].slice(1), 16), description: clip(body, 4000) }], allowedMentions: { parse: [] }, ...(link.length ? { components: link as never } : {}) };
}

/** A bulk delete's page: the deleted messages, for the server's administrators only. */
export function deletedPageUrl(id: string): string {
    return `${(process.env.DELETED_PAGE_BASE_URL ?? "https://robtic.org/discord/deleted").replace(/\/+$/, "")}/${id}`;
}
