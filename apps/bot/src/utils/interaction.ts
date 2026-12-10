import { ERROR_REPLY_LIFETIME_MS, DEFAULT_COMMAND_COOLDOWN_SECONDS, INTERACTION_MESSAGES, SUPER_ADMIN_ID } from "@constants";
import { type ChatInputCommandInteraction, MessageFlags, type Interaction, type GuildMember, type InteractionReplyOptions } from "discord.js";
import type { CommandConfig, ComponentInteraction } from "@typings/command";
import { startCooldown, errorText, clearCooldown } from "@utils";
import { isFeatureEnabled } from "@core/features";
import { getFeatureManifest } from "@core/features/feature-registry";
import { SuperUserRepository } from "@database/repositories";
import { commandGate, getMemberLevel, hasCommandAccessGrant, hasGuildBotAdmin, isGuildOperator } from "@bot/utils/access";
import type { BotClient } from "@core/bot-client";
import { BotError, handleError, classifyError } from "@core/handlers";
import { getUserLang, t } from "@bot/utils/lang";

/** Auto-deletes a bot error reply after a few seconds so it doesn't linger in chat. */
export function scheduleDeletion(deleteFn: () => Promise<unknown>): void {
    setTimeout(() => {
        deleteFn().catch(() => null);
    }, ERROR_REPLY_LIFETIME_MS);
}

/**
 * Cooldown identity for an invocation: the command, plus its subcommand path so that e.g.
 * `/streak claim` and `/streak top` cool down independently.
 *
 * This used to be prefixed with the bot's name, back when six clients shared one cooldown store
 * and moderation's `/mod` had to be kept apart from modmail's. One client owns every command now,
 * and command names are unique across it, so the prefix only made the keys longer.
 */
export function getCooldownKey(interaction: ChatInputCommandInteraction): string {
    const parts = [interaction.commandName];
    try {
        const group = interaction.options.getSubcommandGroup(false);
        if (group) parts.push(group);
        const sub = interaction.options.getSubcommand(false);
        if (sub) parts.push(sub);
    } catch {
    }
    return parts.join(":");
}

/** Charges this invocation's cooldown. False means the user is still cooling down and has been told so. */
export const cooldowns = async (intract: Interaction, command: CommandConfig): Promise<boolean> => {
    const interaction = intract as ChatInputCommandInteraction;

    const cooldownMs = (command.cooldown ?? DEFAULT_COMMAND_COOLDOWN_SECONDS) * 1000;
    const scopeId = interaction.guildId ?? "dm";

    const remaining = startCooldown(interaction.user.id, getCooldownKey(interaction), cooldownMs, scopeId);
    if (remaining === 0) return true;

    await interaction.reply({
        content: errorText(INTERACTION_MESSAGES.cooldownWait(remaining)),
        flags: MessageFlags.Ephemeral,
    });
    scheduleDeletion(() => interaction.deleteReply());
    return false;
};

export interface FeatureGateResult {
    allowed: boolean;
    /** Set when `allowed` is false — what to tell the user. */
    message?: string;
}

/**
 * Whether a command's owning feature is switched on in this guild.
 *
 * Commands with no `feature` always pass, which covers everything outside `features/`. Returns the
 * refusal text rather than replying, because the slash and prefix paths answer very differently —
 * one with an ephemeral embed, the other with a self-deleting chat notice.
 */
export async function checkFeatureEnabled(command: { feature?: string }, guildId: string | null): Promise<FeatureGateResult> {
    if (!command.feature || !guildId) return { allowed: true };
    if (await isFeatureEnabled(guildId, command.feature)) return { allowed: true };

    const manifest = getFeatureManifest(command.feature);
    return {
        allowed: false,
        message: INTERACTION_MESSAGES.featureDisabled(manifest?.description ?? command.feature, command.feature),
    };
}

/**
 * Both entry points reach this: a real interaction, and the duck-typed stand-in
 * build-fake-interaction.ts builds for `!command`. So every check here must read from `member`,
 * never from interaction-only fields like `memberPermissions`, `appPermissions` or `locale` —
 * the stand-in has none of them.
 */
export const checkPermissions = async (
    intract: Interaction,
    command: CommandConfig,
    /**
     * `silent` refuses without replying. Only the bare-shortcut entry point sets it: a one-letter
     * trigger matches ordinary sentences too, so telling every member who starts a message with
     * "l " that they lack permission is noise about a command they never named.
     */
    options?: { silent?: boolean },
): Promise<boolean> => {
    let interaction = intract as ChatInputCommandInteraction;

    const deny = async (reason: string): Promise<false> => {
        if (options?.silent) return false;
        await interaction.reply({ content: errorText(reason), flags: MessageFlags.Ephemeral });
        scheduleDeletion(() => interaction.deleteReply());
        return false;
    };

    if (interaction.user.id === SUPER_ADMIN_ID) return true;

    const member = interaction.member as GuildMember | null;
    const [superUser, granted] = await Promise.all([
        SuperUserRepository.isWhitelisted(interaction.user.id),
        member && interaction.guildId ? hasCommandAccessGrant(interaction.guildId, interaction.commandName, member) : Promise.resolve(false),
    ]);

    if (!member && !superUser && command.scope !== "admin") return deny(INTERACTION_MESSAGES.guildOnlyCommand);

    const gate = commandGate(command, {
        superUser,
        operator: member ? isGuildOperator(member) : false,
        granted,
        score: member ? (await getMemberLevel(member)).score : 0,
    });
    if (gate === "ok") return true;
    if (gate === "superUserOnly") return deny(INTERACTION_MESSAGES.superUserOnly);
    if (gate === "noPermission") return deny(INTERACTION_MESSAGES.noPermission);
    return (member && await hasGuildBotAdmin(member)) ? true : deny(INTERACTION_MESSAGES.serverAdminOnly);
};

export const commandError = async (error: unknown, intract: Interaction, client: BotClient) => {
    let interaction = intract as ChatInputCommandInteraction;
    const classified = classifyError(error);

    handleError(
        new BotError(`[${classified.label}] Error running "${interaction.commandName}": ${classified.detail}`, "COMMAND"),
        `${client.botName}/InteractionCreate`
    );

    if (classified.category === "interaction_expired") return;

    const reply: InteractionReplyOptions = {
        content: errorText(classified.userMessage),
        flags: MessageFlags.Ephemeral,
    };

    try {
        if (interaction.replied || interaction.deferred) {
            const msg = await interaction.followUp(reply);
            if (msg) scheduleDeletion(() => msg.delete());
        } else {
            await interaction.reply(reply);
            scheduleDeletion(() => interaction.deleteReply());
        }
    } catch {
    }
};

export const HandlingComponent = async (interaction: Interaction, client: BotClient): Promise<boolean> => {
    if (
        interaction.isButton() ||
        interaction.isStringSelectMenu() ||
        interaction.isRoleSelectMenu() ||
        interaction.isChannelSelectMenu() ||
        interaction.isUserSelectMenu() ||
        interaction.isMentionableSelectMenu() ||
        interaction.isModalSubmit()
    ) {
        const customId = interaction.customId;

        for (const [, handler] of client.components) {
            const pattern =
                handler.customId instanceof RegExp
                    ? handler.customId
                    : new RegExp(`^${handler.customId}$`);

            if (pattern.test(customId)) {
                const gate = await checkFeatureEnabled(handler, interaction.guildId);
                if (!gate.allowed) {
                    await interaction.reply({ content: errorText(gate.message!), flags: MessageFlags.Ephemeral }).catch(() => null);
                    return true;
                }

                try {
                    await handler.run(interaction as any, client);
                } catch (error) {
                    const classified = classifyError(error);
                    handleError(
                        new BotError(`[${classified.label}] Error handling component "${customId}": ${classified.detail}`, "EVENT"),
                        `${client.botName}/InteractionCreate`
                    );

                    if (classified.category === "interaction_expired") return true;

                    try {
                        if (!interaction.replied && !interaction.deferred) {
                            await interaction.reply({
                                content: errorText(classified.userMessage),
                                flags: MessageFlags.Ephemeral,
                            });
                        }
                    } catch {
                    }
                }
                return true;
            }
        }
        if (!interaction.replied && !interaction.deferred) {
            try {
                await interaction.reply({
                    content: errorText(INTERACTION_MESSAGES.staleComponent),
                    flags: MessageFlags.Ephemeral,
                });
            } catch {
            }
        }
        return true;
    }

    return false;
};

/** Rolls back the cooldown charged for this interaction, for use when the command failed to actually run to completion. */
export const releaseCooldown = (intract: Interaction): void => {
    const interaction = intract as ChatInputCommandInteraction;
    clearCooldown(interaction.user.id, getCooldownKey(interaction), interaction.guildId ?? "dm");
};

/**
 * Guards a panel whose custom id carries the id of whoever opened it.
 *
 * Ownership lives in the custom id rather than in memory, so a panel keeps working across
 * restarts — the trade is that anyone can click it, which is what this refuses.
 */
export async function verifyInvoker(interaction: ComponentInteraction, invokerId: string): Promise<boolean> {
    if (interaction.user.id === invokerId) return true;

    const lang = await getUserLang(interaction.member as GuildMember | null);
    await interaction.reply({ content: t("common.not_your_panel", lang), flags: MessageFlags.Ephemeral }).catch(() => null);
    return false;
}
