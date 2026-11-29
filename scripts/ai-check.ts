/**
 * Robtic AI in Discord: which messages are questions, how long answers get, and that a reply can never ping.
 * No Discord and no database: the pure parts only.
 */
import "./_english";
import { aiTrigger, cutForDiscord, type AiDiscordSettings, type TriggerMessage } from "../apps/bot/src/features/ai/trigger";
import { answerPayload, thinkingPayload, noticePayload, limitLine, safeForDiscord } from "../apps/bot/src/features/ai/reply";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

const BOT = "111111111111111111";
const AI_CH = "222222222222222222";
const FUN_CH = "777777777777777777";
const s: AiDiscordSettings = { enabled: true, channelId: AI_CH, prefix: "?ask", mention: true, roleIds: ["333333333333333333"], instructions: "", fun: { enabled: true, channelId: FUN_CH, roleIds: ["888888888888888888"], perMemberDay: 20, name: "Robo", personality: "" } };
const msg = (over: Partial<TriggerMessage>): TriggerMessage => ({ content: "hello", authorBot: false, webhookId: null, channelId: "999999999999999999", parentId: null, mentionsBot: false, botId: BOT, ...over });

check("a message in the AI channel is a question", aiTrigger(msg({ channelId: AI_CH, content: "how many joined?" }), s, "?")?.question === "how many joined?");
check("a thread in the AI channel counts", aiTrigger(msg({ channelId: "444444444444444444", parentId: AI_CH, content: "hi there" }), s, "?")?.question === "hi there");
check("a command in the AI channel is left to commands", aiTrigger(msg({ channelId: AI_CH, content: "?points" }), s, "?") === null);
check("the AI prefix wins over the command prefix", aiTrigger(msg({ content: "?ask what is automod" }), s, "?")?.question === "what is automod");
check("an empty prefix question is ignored", aiTrigger(msg({ content: "?ask   " }), s, "?") === null);
check("a mention asks, and the mention is removed", aiTrigger(msg({ content: `<@${BOT}> who is top?`, mentionsBot: true }), s, "?")?.question === "who is top?");
check("a nickname mention is removed too", aiTrigger(msg({ content: `<@!${BOT}>   help`, mentionsBot: true }), s, "?")?.question === "help");
check("mentions off: a mention is ignored", aiTrigger(msg({ content: `<@${BOT}> hi`, mentionsBot: true }), { ...s, mention: false }, "?") === null);
check("a bot author is ignored", aiTrigger(msg({ channelId: AI_CH, authorBot: true }), s, "?") === null);
check("a webhook is ignored", aiTrigger(msg({ channelId: AI_CH, webhookId: "555555555555555555" }), s, "?") === null);
check("an ordinary message elsewhere is ignored", aiTrigger(msg({ content: "just chatting" }), s, "?") === null);
check("switched off: nothing is a question", aiTrigger(msg({ channelId: AI_CH }), { ...s, enabled: false }, "?") === null);

const long = cutForDiscord("x".repeat(2500));
check("long answers are cut to 1,900 with …", long.length <= 1900 && long.endsWith("…"), String(long.length));
check("short answers stay as they are", cutForDiscord("short") === "short");

const answer = answerPayload("hi @everyone <@&1>", "666666666666666666", { mode: "fun", left: 12 });
check("the answer can never ping", JSON.stringify(answer.allowedMentions) === JSON.stringify({ parse: [] }));
check("Thinking… can't ping either", JSON.stringify(thinkingPayload().allowedMentions) === JSON.stringify({ parse: [], repliedUser: false }));
check("a notice can't ping", JSON.stringify(noticePayload("x").allowedMentions) === JSON.stringify({ parse: [] }));
const row = (answer.components?.[0] as { components: Array<{ data: Record<string, unknown> }> } | undefined)?.components ?? [];
check("the answer has the answers-left button and the FAQ link", row.length === 2 && row[0]!.data.custom_id === "ai_left_fun_666666666666666666" && row[1]!.data.url === "https://robtic.org/support");
check("the button says how many are left", String(row[0]?.data.label ?? "").includes("12"));

// Review fixes
const word: AiDiscordSettings = { ...s, prefix: "ai" };
check("a word prefix needs a space after it: airplane is not a question", aiTrigger(msg({ content: "airplane mode?" }), word, "?") === null);
check("a word prefix with a space asks", aiTrigger(msg({ content: "ai how many joined" }), word, "?")?.question === "how many joined");
check("a prefix ending in punctuation needs no space", aiTrigger(msg({ content: "!!how" }), { ...s, prefix: "!!" }, "?")?.question === "how");
check("?a doesn't take ?avatar", aiTrigger(msg({ content: "?avatar" }), { ...s, prefix: "?a" }, "!") === null);
const safe = safeForDiscord("[Claim Nitro](https://phish.example/x) and [Docs](https://docs.robtic.org/a) see https://evil.example/y @everyone @here");
check("a masked off-site link becomes plain text", !safe.includes("](https://phish.example") && safe.includes("Claim Nitro"), safe);
check("a robtic.org link stays a link", safe.includes("[Docs](https://docs.robtic.org/a)"), safe);
check("a bare off-site link can't embed", safe.includes("<https://evil.example/y>"), safe);
check("@everyone and @here are broken", !/@everyone|@here/.test(safe), safe);
check("the answer payload uses the safe text", !String(answerPayload("[x](https://phish.example)", "1", { mode: "agent", usedPct: 5 }).content).includes("](https://phish"));
check("a burst limit says slow down, not \"no answers left\"", /slow/i.test(limitLine({ blocked: "burst", left: 17, moreAt: new Date(Date.now() + 360_000).toISOString() })));
check("a day limit says none left", /no answers left/i.test(limitLine({ blocked: "day", left: 0, moreAt: null })));

// Two modes: the agent and the fun chatbot
check("a message in the agent channel is for the agent", aiTrigger(msg({ channelId: AI_CH, content: "stats?" }), s, "?")?.mode === "agent");
check("a message in the chatbot channel is for the chatbot", aiTrigger(msg({ channelId: FUN_CH, content: "tell me a joke" }), s, "?")?.mode === "fun");
check("a mention in the chatbot channel goes to the chatbot", aiTrigger(msg({ channelId: FUN_CH, content: `<@${BOT}> hi`, mentionsBot: true }), s, "?")?.mode === "fun");
check("a mention elsewhere goes to the agent", aiTrigger(msg({ content: `<@${BOT}> hi`, mentionsBot: true }), s, "?")?.mode === "agent");
check("a command in the chatbot channel stays a command", aiTrigger(msg({ channelId: FUN_CH, content: "?points" }), s, "?") === null);
check("chatbot off: its channel is quiet", aiTrigger(msg({ channelId: FUN_CH, content: "hey" }), { ...s, fun: { ...s.fun, enabled: false } }, "?") === null);
const agentAnswer = answerPayload("ok", "666666666666666666", { mode: "agent", usedPct: 23 });
const agentRow = (agentAnswer.components?.[0] as { components: Array<{ data: Record<string, unknown> }> } | undefined)?.components ?? [];
check("the agent's button shows the server's share used", agentRow[0]?.data.custom_id === "ai_left_agent_666666666666666666" && String(agentRow[0]?.data.label).includes("23%"));
check("an agent limit talks about the server, not the person", /server/i.test(limitLine({ blocked: "day", moreAt: null }, "agent")));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll AI checks passed.");
