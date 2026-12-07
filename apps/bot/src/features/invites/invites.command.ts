import type { CommandConfig } from "@typings/command";
import { buildFeatureCommands } from "@core/features";
import { invitesFeature } from "./invites";
import { invites } from "./commands/invites";
import { info } from "./commands/info";

export default buildFeatureCommands(invitesFeature, {
    invites,
    invited: info,
}) satisfies CommandConfig[];
