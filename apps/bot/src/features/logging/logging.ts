import { defineFeature } from "@typings/feature";

/**
 * The switch for the server's logs (the audit log and the log channels set on the dashboard). Writing a log is shared
 * infrastructure (`utils/server-log`, `features/audit-log`); this manifest only lets a server turn logging off.
 *
 * `default-on`: with nothing configured the bot simply writes no logs, so there is nothing to consent to.
 */
export const loggingFeature = defineFeature({
    key: "logging",
    description: "Log channel routing",
    activation: "default-on",
    commands: [],
});
