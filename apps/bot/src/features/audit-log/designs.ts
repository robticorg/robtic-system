import type { MessageCreateOptions } from "discord.js";
import { auditEventDef } from "@constants";
import type { AuditCategory, AuditChange, AuditEvent } from "@typings/audit-event";
import { L } from "@utils";
import { designPayload, type AnnounceDesign } from "@bot/utils/announce-design";

/** One colour per category, so a shared log channel still reads at a glance. */
export const AUDIT_COLORS: Record<AuditCategory, string> = {
    channels: "#5865F2", threads: "#4F7CFF", roles: "#EB459E", members: "#57F287", moderation: "#ED4245", messages: "#FEE75C",
    voice: "#3BA55C", invites: "#00A8FC", server: "#99AAB5", expressions: "#F47FFF", events: "#FAA61A", automod: "#ED7B42", other: "#80848E", robtic: "#9B59B6",
};

/** Placeholders every design can use (the dashboard lists the same ones). */
export const AUDIT_PLACEHOLDERS = [
    "{event}", "{actor}", "{actor.id}", "{actor.name}", "{target}", "{target.id}", "{target.name}", "{channel}", "{reason}", "{changes}",
    "{before}", "{after}", "{time}", "{server}", "{message.content}", "{invite.code}",
] as const;

const MAX_CONTENT = 1500;
const MAX_CHANGES = 1000;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const show = (v: unknown): string => {
    if (v === null || v === undefined || v === "") return L("none", "لا شيء");
    if (typeof v === "boolean") return v ? L("on", "مفعل") : L("off", "مطفأ");
    if (Array.isArray(v)) return v.length ? v.map(String).join(", ") : L("none", "لا شيء");
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
};

function changeLine(c: AuditChange): string {
    if (c.key === "permissions" || c.key === "allow" || c.key === "deny") {
        const added = (c.after as string[] | null) ?? [];
        const removed = (c.before as string[] | null) ?? [];
        return [`**${c.key}**`, ...added.map((p) => `+ ${p}`), ...removed.map((p) => `− ${p}`)].join("\n");
    }
    if (c.key === "roles") {
        const added = (c.after as string[] | null) ?? [];
        const removed = (c.before as string[] | null) ?? [];
        return [...added.map((r) => `+ ${r}`), ...removed.map((r) => `− ${r}`)].join("\n");
    }
    return `**${c.key}**: ${clip(show(c.before), 200)} → ${clip(show(c.after), 200)}`;
}

function mentionOf(type: string, id: string, name: string): string {
    if (type === "member") return `<@${id}> (${name})`;
    if (type === "channel" || type === "thread") return `<#${id}> (${name})`;
    if (type === "role") return `<@&${id}> (${name})`;
    return name;
}

/** Every placeholder filled for one event. Mentions never ping (posts use `allowedMentions: { parse: [] }`). */
export function auditPlaceholders(e: AuditEvent, guildName: string): Record<string, string> {
    const def = auditEventDef(e.event);
    const content = e.extra.content;
    const first = e.changes[0];
    return {
        "{event}": def ? L(def.name, def.nameAr) : e.event,
        // Done through the bot for a command: the person, and the command they used.
        "{actor}": e.actor ? `<@${e.actor.id}> (${e.actor.name})${e.extra.viaBot && typeof e.extra.command === "string" ? ` · /${e.extra.command}` : ""}` : L("Unknown", "غير معروف"),
        "{actor.id}": e.actor?.id ?? "",
        "{actor.name}": e.actor?.name ?? "",
        "{target}": e.target ? mentionOf(e.target.type, e.target.id, e.target.name) : "",
        "{target.id}": e.target?.id ?? "",
        "{target.name}": e.target?.name ?? "",
        "{channel}": e.channelId ? `<#${e.channelId}>` : "",
        "{reason}": e.reason ?? "",
        "{changes}": clip(e.changes.map(changeLine).join("\n"), MAX_CHANGES),
        "{before}": first ? clip(show(first.before), 500) : "",
        "{after}": first ? clip(show(first.after), 500) : "",
        "{time}": `<t:${Math.floor(e.at.getTime() / 1000)}:f>`,
        "{server}": guildName,
        "{message.content}": typeof content === "string" ? clip(content, MAX_CONTENT) : content === null ? L("content not available", "المحتوى غير متوفر") : "",
        "{invite.code}": typeof e.extra.code === "string" ? e.extra.code : "",
    };
}

export function fillWith(values: Record<string, string>): (s: string) => string {
    return (s) => s.replace(/\{[a-z.]+\}/gi, (k) => values[k] ?? k);
}

/** The built-in design for a category, as the builder stores it — the dashboard seeds "Customize" with the same. */
export function defaultAuditDesign(category: AuditCategory): AnnounceDesign {
    return {
        format: "embed",
        embed: {
            color: AUDIT_COLORS[category],
            title: "{event}",
            description: category === "messages" ? "{message.content}" : "",
            fields: [
                { name: L("By", "بواسطة"), value: "{actor}", inline: true },
                { name: L("Target", "الهدف"), value: "{target}", inline: true },
                { name: L("Changes", "التغييرات"), value: "{changes}", inline: false },
                { name: L("Reason", "السبب"), value: "{reason}", inline: false },
            ],
            footer: "{server}",
        },
    };
}

/**
 * The message for one event. A custom design is filled as is; the built-in one leaves out fields that came out empty
 * (no reason, no changes), so it never shows blank boxes.
 */
export function renderAuditMessage(e: AuditEvent, design: AnnounceDesign | null, guildName: string): MessageCreateOptions | null {
    const values = auditPlaceholders(e, guildName);
    const fill = fillWith(values);
    if (design) return designPayload(design, fill);
    const d = defaultAuditDesign(e.category);
    const embed = d.embed!;
    const fields = (embed.fields ?? []).map((f) => ({ ...f, value: fill(f.value) })).filter((f) => f.value.trim());
    const extra: { name: string; value: string; inline: boolean }[] = [];
    if (e.channelId && e.category !== "channels") extra.push({ name: L("Channel", "الروم"), value: `<#${e.channelId}>`, inline: true });
    if (e.category === "messages" && typeof e.extra.authorId === "string") extra.push({ name: L("Author", "الكاتب"), value: `<@${e.extra.authorId}>`, inline: true });
    if (e.event === "message_update" && typeof e.extra.before === "string") extra.push({ name: L("Before", "قبل"), value: clip(e.extra.before, 1000), inline: false });
    return designPayload({ format: "embed", embed: { ...embed, description: fill(embed.description ?? ""), fields: [...fields, ...extra] } }, (s) => s, { parse: [] });
}
