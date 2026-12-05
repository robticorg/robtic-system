/**
 * Temp voice (Documents/temp_voice.md): the rules that need no Discord or database. Room names and blocked words,
 * the room's number, who may press a control, which controls the board shows (and where), the permissions a room's
 * state turns into, and Discord's rename limit.
 */
import "./_english";
import {
    boardLayout, canUseControl, nameProblem, nextRoomNumber, renameWaitMs, roomName, roomOverwrites, defaultTvControls, resolveTvControls, TV_ACTIONS, TV_ROWS, type TvControls,
} from "@constants/temp-voice";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
};

// Names: the hub's pattern with {user} and {count}, at most 100 characters; blocked words refuse a name.
check("pattern fills {user} and {count}", roomName("{user}’s room #{count}", "robo", 3) === "robo’s room #3");
check("an empty result falls back to the user's name", roomName("   ", "robo", 1) === "robo");
check("a name is cut to Discord's 100", roomName("x".repeat(150), "robo", 1).length === 100);
check("blocked words refuse a name, any case", nameProblem("Free NITRO here", ["nitro"]) !== null);
check("a word inside another isn't blocked", nameProblem("Assassin squad", ["ass"]) === null);
check("an empty name is refused", nameProblem("   ", []) !== null);
check("a clean name passes", nameProblem("Chill zone", ["nitro"]) === null);

// {count}: the smallest number not used by the hub's open rooms.
check("first room is 1", nextRoomNumber([]) === 1);
check("a gap is reused", nextRoomNumber([1, 3]) === 2);
check("after 1,2,3 comes 4", nextRoomNumber([3, 1, 2]) === 4);

// Who may press: the owner or the staff role; Claim only when the owner left, and not by the owner.
const base = { userId: "u1", ownerId: "u1", isStaff: false, ownerInRoom: true, inRoom: true, shown: true };
check("the owner may", canUseControl({ ...base, action: "lock" }) === null);
check("someone else may not", canUseControl({ ...base, action: "lock", userId: "u2" }) !== null);
check("the staff role may", canUseControl({ ...base, action: "lock", userId: "u2", isStaff: true }) === null);
check("a hidden control is refused, even for the owner", canUseControl({ ...base, action: "lock", shown: false }) !== null);
check("Claim: refused while the owner is in the room", canUseControl({ ...base, action: "claim", userId: "u2" }) !== null);
check("Claim: anyone in the room once the owner left", canUseControl({ ...base, action: "claim", userId: "u2", ownerInRoom: false }) === null);
check("Claim: not from outside the room", canUseControl({ ...base, action: "claim", userId: "u2", ownerInRoom: false, inRoom: false }) !== null);
check("Claim: the owner already owns it", canUseControl({ ...base, action: "claim", ownerInRoom: false }) !== null);

// The board: shown controls, buttons in the dashboard's rows, the rest in one menu; Bring music only when allowed.
const item = (shown = true, placement?: "button" | "menu") => ({ shown, label: "", emoji: "", style: "secondary" as const, description: "", ...(placement ? { placement } : {}) });
const controls: TvControls = { display: "buttons", placeholder: "Manage", items: Object.fromEntries(TV_ACTIONS.map((a) => [a, item()])) as TvControls["items"] };
controls.items.region = item(false);
controls.items.kick = item(true, "menu");
const l = boardLayout(controls, { music: true });
check("every action sits in exactly one row", TV_ROWS.flat().sort().join() === [...TV_ACTIONS].sort().join());
check("hidden controls are left out", !l.rows.flat().includes("region") && !l.menu.includes("region"));
check("a control placed in the menu goes there", l.menu.includes("kick") && !l.rows.flat().includes("kick"));
check("rows hold at most 5", l.rows.every((r) => r.length <= 5));
check("Bring music hides when the hub doesn't allow it", !boardLayout(controls, { music: false }).rows.flat().includes("music"));
check("old saves without placement follow display", boardLayout({ ...controls, display: "menu", items: { ...controls.items, kick: item() } }, { music: true }).rows.length === 0);
check("a saved order is followed", boardLayout({ ...controls, rows: [["lock", "rename"]] }, { music: true }).rows[0]!.slice(0, 2).join() === "lock,rename");
const split = boardLayout({ ...controls, rows: [["rename", "limit", "status", "bitrate", "lock", "hide"]] }, { music: true }).rows;
check("a saved row of 6 is split: 5, then the 6th starts the next row", split[0]!.length === 5 && split[1]![0] === "hide" && split.every((r) => r.length <= 5));
check("buttons left out of a saved order still show", boardLayout({ ...controls, rows: [["lock"]] }, { music: true }).rows.flat().includes("trust"));
const allMenu = { ...controls, display: "menu" as const, items: Object.fromEntries(TV_ACTIONS.map((a) => [a, item(true, "menu")])) as TvControls["items"] };
check("the menu follows a saved order", boardLayout({ ...allMenu, menu: ["delete", "lock"] }, { music: true }).menu.slice(0, 3).join() === "delete,lock,rename");
check("default controls use the app's own emojis (except Bring music)", TV_ACTIONS.filter((a) => a !== "music").every((a) => /^<:\w+:\d+>$/.test(defaultTvControls().items[a].emoji)));
check("default buttons show an emoji, no text", TV_ACTIONS.every((a) => defaultTvControls().items[a].label === "" && defaultTvControls().items[a].emoji !== ""));

// Permissions: the owner and the bot always in; lock = no Connect for everyone, hide = no View, chat = no Send.
const ow = roomOverwrites({ everyoneId: "E", ownerId: "O", botId: "B", staffRoleId: "S", locked: true, hidden: false, chatLocked: true, trusted: ["T"], blocked: ["X"] });
const find = (id: string) => ow.find((o) => o.id === id);
check("locked: everyone can't connect", find("E")?.deny.includes("Connect") === true);
check("chat locked: everyone can't send", find("E")?.deny.includes("SendMessages") === true);
check("not hidden: everyone still sees it", !find("E")?.deny.includes("ViewChannel"));
check("the owner can connect, see, send and move people", ["Connect", "ViewChannel", "SendMessages", "MoveMembers"].every((p) => find("O")?.allow.includes(p as never)));
check("the bot can always manage it", ["Connect", "ViewChannel", "ManageChannels", "MoveMembers"].every((p) => find("B")?.allow.includes(p as never)));
check("trusted can connect and see while locked", find("T")?.allow.includes("Connect") === true);
check("blocked can't connect", find("X")?.deny.includes("Connect") === true);
check("the staff role is let in", find("S")?.allow.includes("Connect") === true);
const open = roomOverwrites({ everyoneId: "E", ownerId: "O", botId: "B", staffRoleId: null, locked: false, hidden: false, chatLocked: false, trusted: [], blocked: [] });
check("an open room adds nothing for everyone", !open.find((o) => o.id === "E")?.deny.length);
check("no staff role: no entry for it", open.every((o) => o.id !== "S"));

// Boards saved with an earlier default emoji show today's.
{
    const d = defaultTvControls().items;
    const up = resolveTvControls({ items: { rename: { label: "Rename", emoji: "✏️" }, lock: { label: "", emoji: "🔒" }, kick: { label: "Boot", emoji: "👢" }, hide: { label: "Hide", emoji: "🔥" } } }).items;
    check("old default rename: today's emoji, no label", up.rename.emoji === d.rename.emoji && up.rename.label === "");
    check("old emoji-only lock: today's emoji", up.lock.emoji === d.lock.emoji);
    check("own label kept with an old default emoji", up.kick.label === "Boot" && up.kick.emoji === d.kick.emoji);
    check("own emoji kept", up.hide.emoji === "🔥" && up.hide.label === "Hide");
}

// Renames: Discord allows 2 per channel every 10 minutes.
const now = 1_000_000_000;
check("no renames yet: no wait", renameWaitMs([], now) === 0);
check("one rename: no wait", renameWaitMs([now - 60_000], now) === 0);
check("two in the last 10 min: wait until the older is 10 min old", renameWaitMs([now - 60_000, now - 120_000], now) === 600_000 - 120_000);
check("old renames don't count", renameWaitMs([now - 700_000, now - 800_000], now) === 0);

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
