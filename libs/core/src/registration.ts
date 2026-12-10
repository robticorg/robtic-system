import { type Collection, Routes, type REST } from "discord.js";
import type { CommandConfig } from "@typings/command";
import { Logger } from "@logger";

/**
 * The character budget Discord actually measures a command against.
 *
 * Its limit covers the combined length of every name, description and choice value in one command
 * — not the serialised JSON, which is roughly twice as long because of keys and punctuation.
 * Measuring the wrong thing here would mean warning at half the real ceiling and sending people
 * to split commands that are nowhere near it.
 */
function commandCharacterCount(node: unknown): number {
    if (Array.isArray(node)) {
        return node.reduce<number>((total, entry) => total + commandCharacterCount(entry), 0);
    }

    if (typeof node !== "object" || node === null) return 0;

    let total = 0;

    for (const [key, value] of Object.entries(node)) {
        if (typeof value === "string" && (key === "name" || key === "description" || key === "value")) {
            total += value.length;
        } else if (typeof value === "object" && value !== null) {
            total += commandCharacterCount(value);
        }
    }

    return total;
}

/**
 * Serialises the loaded commands into the one list published on the bot.
 *
 * Super-user commands (`scope: "admin"`: /system, /whitelist, /set-log-guild) are left out: published globally they
 * showed in every server's picker and refused everyone else. They stay loaded, so super users run them as text
 * commands (`!system status`, `!whitelist add @user`).
 *
 * A command whose builder throws is skipped with an error rather than aborting the batch, so one
 * malformed command cannot take every other command offline.
 */
export function buildCommandPayload(commands: Collection<string, CommandConfig>, botName: BotName): object[] {
    const payload: object[] = [];

    for (const [name, command] of commands) {
        if (command.scope === "admin") continue;
        try {
            const json = command.data.toJSON();

            const size = commandCharacterCount(json);
            if (size > 6500) {
                Logger.warn(
                    `Command "${name}" uses ${size} of Discord's 8000-character budget. ` +
                    `Split a subcommand group out before it starts failing to register.`,
                    botName,
                );
            }

            payload.push(json);
        } catch (error) {
            Logger.error(
                `Command "${name}" is invalid and was skipped so the rest can still register: ${error}`,
                botName,
            );
        }
    }

    return payload;
}

/**
 * Publishes the slash commands **on the bot itself** (global commands), so every server the bot is
 * added to already has them. Nothing is registered on a guild. Super-user (admin-scope) commands are
 * not published: they run as text commands only (see `buildCommandPayload`).
 *
 * One publish is one request: the bot's global list is replaced, and Discord updates every server
 * from it. It runs once per bot start (and from the deploy workflow on every update).
 *
 * Needs only a REST client and the application id, not a gateway session, so the same code runs
 * at bot startup and from `apps/bot/src/register-commands.ts` in the deploy workflow.
 *
 * Returns false when any route failed to publish.
 */
export async function publishCommands(
    rest: REST,
    applicationId: string,
    commands: Collection<string, CommandConfig>,
    botName: BotName,
): Promise<boolean> {
    if (commands.size === 0) {
        Logger.error("No commands loaded — refusing to publish an empty command list", botName);
        return false;
    }

    const payload = buildCommandPayload(commands, botName);

    return putCommandRoute(rest, Routes.applicationCommands(applicationId), payload, "the bot (global)", botName);
}

/**
 * Publishes one payload to one route.
 *
 * `rest.put` fully replaces a route's command list, so this is also how a route is emptied: pass an
 * empty payload. Failures are reported and swallowed; the caller gets `false` and decides.
 */
export async function putCommandRoute(
    rest: REST,
    route: `/${string}`,
    payload: object[],
    label: string,
    botName: BotName,
): Promise<boolean> {
    try {
        await rest.put(route, { body: payload });
        Logger.success(`Registered ${payload.length} commands to ${label}`, botName);
        return true;
    } catch (error) {
        reportRegistrationFailure(error, payload, label, botName);
        return false;
    }
}

function reportRegistrationFailure(error: unknown, payload: object[], label: string, botName: BotName): void {
    const raw = (error as { rawError?: { errors?: Record<string, unknown>; message?: string } }).rawError;

    Logger.error(`Failed to register commands to ${label}: ${(error as Error).message}`, botName);

    if (!raw?.errors) return;

    for (const [index, detail] of Object.entries(raw.errors)) {
        const name = (payload[Number(index)] as { name?: string })?.name ?? `#${index}`;
        Logger.error(`  → "${name}": ${JSON.stringify(detail)}`, botName);
    }
}
