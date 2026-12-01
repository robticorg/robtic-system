import type { AuditEvent } from "@typings/audit-event";

/**
 * When a command makes the bot act (/ban, /kick, /role, a nickname, a move…), Discord's audit log names the bot. The
 * person who ran the command is the real author: commands are remembered for a short while with the ids they were
 * pointed at, and a bot action on one of those ids becomes that person's, marked "through the bot".
 */
export interface CommandRun {
    guildId: string; userId: string; userName: string; command: string; targets: string[]; at: number;
    /** Where the command ran: a purge there (clear) is that person's, though Discord names the bot. */
    channelId?: string | null;
}

const SNOWFLAKE = /^\d{15,22}$/;
/** Commands that bulk delete in the channel they run in (/clear, !clear, a clear shortcut). */
export const PURGE_COMMANDS: ReadonlySet<string> = new Set(["clear"]);

/** Ids a slash command was pointed at: user, channel, role and mentionable options, and ids typed into text options. */
export function commandTargets(options: readonly { type: number; value?: unknown; options?: readonly unknown[] }[] | null | undefined): string[] {
    const out: string[] = [];
    const walk = (list: readonly { type: number; value?: unknown; options?: readonly unknown[] }[]) => {
        for (const o of list) {
            if (o.options?.length) walk(o.options as never);
            const v = typeof o.value === "string" ? o.value.trim() : "";
            if (!v) continue;
            // 6 user, 7 channel, 8 role, 9 mentionable; 3 string only when it is an id (/unban 1234…).
            if ([6, 7, 8, 9].includes(o.type) || (o.type === 3 && SNOWFLAKE.test(v))) out.push(v);
        }
    };
    walk(options ?? []);
    return out;
}

/** Ids in a prefix command's text: <@user>, <@&role>, <#channel> and bare ids. */
export function textTargets(text: string): string[] {
    return [...text.matchAll(/<(?:@[!&]?|#)(\d{15,22})>|\b(\d{15,22})\b/g)].map((m) => m[1] ?? m[2]!);
}

export function createAttribution(opts: { windowMs: number; max?: number }) {
    const runs: CommandRun[] = [];
    const max = opts.max ?? 500;
    return {
        record(run: CommandRun): void {
            const purge = !!run.channelId && PURGE_COMMANDS.has(run.command);
            if (!run.targets.length && !purge) return;
            runs.push(run);
            if (runs.length > max) runs.splice(0, runs.length - max);
        },
        /** The event with the command's user as its actor, when the bot did it for a recent command; else unchanged. */
        apply(e: AuditEvent, botId: string | null | undefined): AuditEvent {
            if (!botId || e.actor?.id !== botId) return e;
            const at = e.at.getTime();
            const ids = new Set([e.target?.id, ...(((e.extra.roles as { id: string }[] | undefined) ?? []).map((r) => r.id))].filter(Boolean) as string[]);
            for (let i = runs.length - 1; i >= 0; i--) {
                const r = runs[i]!;
                if (r.guildId !== e.guildId || at < r.at - 1_000 || at - r.at > opts.windowMs) continue;
                const purgeHere = e.event === "message_bulk_delete" && PURGE_COMMANDS.has(r.command) && !!r.channelId && r.channelId === e.channelId;
                if (!purgeHere && !r.targets.some((t) => ids.has(t))) continue;
                return { ...e, actor: { id: r.userId, name: r.userName, isBot: false }, extra: { ...e.extra, viaBot: true, command: r.command } };
            }
            return e;
        },
    };
}

/** The bot's own: commands of the last 30 seconds. */
export const attribution = createAttribution({ windowMs: 30_000 });
