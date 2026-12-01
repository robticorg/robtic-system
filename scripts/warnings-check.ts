/**
 * Warnings (Documents/warnings.md): numbered per server, removed ones keep history, and each server picks what a
 * warning is worth and what happens automatically at a number of warnings. These check the rules that don't need a
 * database: points, the automatic step, cleaning the dashboard's settings, reading "#12", and the autocomplete line.
 */
import "./_english";
import { cleanWarnSteps, levelPoints, parseWarnNo, stepAt, warnChoice, warnPointsOf, WARN_POINTS_DEFAULT } from "@constants/warnings";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

// Points per warning: today's 5 unless the server chose another (0 = only a record), never outside 0–100.
check("default points per warning is 5", warnPointsOf(undefined) === 5 && WARN_POINTS_DEFAULT === 5);
check("a server's own points are used", warnPointsOf({ warnPoints: 12 }) === 12);
check("0 points: a warning is only a record", warnPointsOf({ warnPoints: 0 }) === 0);
check("points are kept within 0–100", warnPointsOf({ warnPoints: 500 }) === 100 && warnPointsOf({ warnPoints: -3 }) === 0);

// The level: warnings at the server's points, mutes 10, jails 20 (stored as ban/tempban), capped at 100.
check("level uses the server's warning points", levelPoints({ warn: 3, mute: 1 }, 8) === 3 * 8 + 10);
check("jails count 20 whether ban or tempban", levelPoints({ ban: 1, tempban: 1 }, 5) === 40);
check("level never passes 100", levelPoints({ warn: 50 }, 5) === 100);
check("0-point warnings don't raise the level", levelPoints({ warn: 9 }, 0) === 0);

// Automatic actions: the step whose count is reached exactly (it runs once, when the count gets there).
const steps = cleanWarnSteps([{ count: 5, action: "jail", amount: 7 }, { count: 3, action: "mute", amount: 1 }]);
check("steps are sorted by count", steps.map((s) => s.count).join(",") === "3,5");
check("the step at exactly 3 warnings", stepAt(3, steps)?.action === "mute");
check("no step at 4 warnings", stepAt(4, steps) === null);
check("the step at 5 warnings is a 7-day jail", stepAt(5, steps)?.action === "jail" && stepAt(5, steps)?.amount === 7);

// Cleaning what the dashboard saved: bad rows are dropped, not trusted.
check("unknown actions are dropped", cleanWarnSteps([{ count: 2, action: "explode", amount: 1 }]).length === 0);
check("a count is 1 to 50", cleanWarnSteps([{ count: 0, action: "kick", amount: null }, { count: 51, action: "kick", amount: null }]).length === 0);
check("two steps can't share a count", cleanWarnSteps([{ count: 3, action: "mute", amount: 1 }, { count: 3, action: "kick", amount: null }]).length === 1);
check("at most 5 steps", cleanWarnSteps(Array.from({ length: 8 }, (_, i) => ({ count: i + 1, action: "kick", amount: null }))).length === 5);
check("mute and timeout last 1 to 672 hours", cleanWarnSteps([{ count: 1, action: "mute", amount: 673 }, { count: 2, action: "timeout", amount: 0 }]).length === 0);
check("a jail lasts 1 to 365 days", cleanWarnSteps([{ count: 1, action: "jail", amount: 366 }]).length === 0);
check("kick and ban take no time", cleanWarnSteps([{ count: 1, action: "ban", amount: 3 }])[0]?.amount === null);
check("not a list: no steps", cleanWarnSteps("nope").length === 0);

// "!warn remove @user 12" and the slash option both read the warning's number.
check("reads 12 and #12", parseWarnNo("12") === 12 && parseWarnNo("#12") === 12 && parseWarnNo(" #7 ") === 7);
check("refuses non-numbers and 0", parseWarnNo("abc") === null && parseWarnNo("0") === null && parseWarnNo("") === null);

// The autocomplete line: number, reason, how long ago; the value is the number.
const now = Date.UTC(2026, 11, 1, 12);
const c = warnChoice({ warnNo: 12, reason: "Spam in #general", createdAt: new Date(now - 3 * 86_400_000) }, now);
check("choice reads “#12 · Spam in #general · 3 d ago”", c.name === "#12 · Spam in #general · 3 d ago", c.name);
check("choice value is the number", c.value === "12");
check("a long reason is cut to Discord's 100", warnChoice({ warnNo: 1, reason: "x".repeat(300), createdAt: new Date(now) }, now).name.length <= 100);

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
