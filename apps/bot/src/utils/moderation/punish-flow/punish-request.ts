import type { PunishType } from "@typings/punishment";
import { PUNISH_EXTRA_NONE } from "@constants";
import { PunishRequestRepository } from "@database/repositories";

export interface PunishRequestInput {
    guildId: string;
    type: PunishType;
    targetId: string;
    reasonKey: string;
    moderatorId: string;
    extra?: string;
}

/** The proof form for a saved request: `punish_proof:<request id>`. */
export const proofModalCustomId = (requestId: string): string => `punish_proof:${requestId}`;

/** The "Submit proof" button in a moderator's DMs: `punish_shortcut:<request id>`. */
export const shortcutButtonCustomId = (requestId: string): string => `punish_shortcut:${requestId}`;

/** Saves a punishment that is waiting for the moderator's proof; its id goes into the proof form and the DM button. */
export function openProofRequest(input: PunishRequestInput): Promise<string> {
    return PunishRequestRepository.create({ ...input, extra: input.extra ?? PUNISH_EXTRA_NONE, status: "proof" });
}
