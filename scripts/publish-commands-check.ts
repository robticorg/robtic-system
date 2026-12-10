/** Slash command publishing: global only, super-user commands left out. */
import "./_english";
import { Collection } from "discord.js";
import { publishCommands } from "@core/registration";

let failures = 0;
const check = (name: string, ok: boolean) => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
    if (!ok) failures++;
};
const ID = "1293702554663784561";

// ── Slash command registration: on the bot (global) ──────────────────────────────────────────
const APP = "999999999999999999";

const command = (name: string, scope?: string) => ({ scope, data: { toJSON: () => ({ name, description: name }) } });
const commands = new Collection<string, unknown>([
    ["level", command("level")],
    ["system", command("system", "admin")],
]);

const puts = new Map<string, string[]>();
const rest = {
    async put(route: string, { body }: { body: Array<{ name: string }> }) {
        const guild = /guilds\/(\d+)/.exec(route)?.[1];
        puts.set(guild ?? "global", body.map(c => c.name));
    },
    async get() { return [{ name: "level" }]; },
};

const ok = await publishCommands(rest as never, APP, commands as never, "test" as never);
check("the publish succeeds", ok);
check("every command is registered on the bot (global), except super-user ones (text commands only)",
    JSON.stringify(puts.get("global")) === JSON.stringify(["level"]));
check("no command is registered on a guild", [...puts].every(([route, names]) => route === "global" || names.length === 0));

puts.clear();
process.env.COMMAND_GUILD_ID = ID;
await publishCommands(rest as never, APP, commands as never, "test" as never);
check("COMMAND_GUILD_ID no longer moves commands onto a guild",
    JSON.stringify(puts.get("global")) === JSON.stringify(["level"]) && !puts.has(ID));
delete process.env.COMMAND_GUILD_ID;
check("a publish is a single request to the bot — no guild is touched",
    puts.size === 1 && puts.has("global"));

if (failures > 0) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll command publishing checks passed.");
process.exit(0);
