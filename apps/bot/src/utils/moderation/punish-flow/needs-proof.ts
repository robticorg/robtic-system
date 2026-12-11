import type { GuildMember } from "discord.js";
import { isSeniorModerator } from "@bot/utils/access";

/** Senior moderators (operators and bot-admin roles) are exempt from the proof-of-evidence requirement. */
export async function needsProof(member: GuildMember): Promise<boolean> {
    return !(await isSeniorModerator(member));
}
