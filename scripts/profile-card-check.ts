/**
 * Draws the four /profile cards with sample data (the designer's preview values) to OUT_DIR, so they can be compared
 * with Canvas/Preview by eye. `bun run test:profile-card [out dir]`.
 */
import "./_english";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderHistoryCard, renderProfileCard, renderStaffCard } from "@bot/utils/profile/render-profile-card";
import type { HistoryCard, ProfileCard, StaffCard } from "@bot/utils/profile/profile-data";

const out = process.argv[2] ?? path.join(process.cwd(), "logs", "profile-cards");
mkdirSync(out, { recursive: true });

const head = { displayName: "Amine", username: "amine.dev", avatarUrl: "", accent: "#5B8DEF" };
const roles = ["Tech Lead#e9c46a", "Senior Moderator#e5484d", "Moderator#f08a4b", "Developer#5b8def", "Designer#a78bfa", "Event Team#4cc38a", "Mentor#38bdf8", "Content#f472b6", "Level 20+#e9c46a", "Active#4cc38a", "Voice Regular#9a9da6", "Python#38bdf8", "JavaScript#5b8def", "Member#9a9da6", "Verified#9a9da6"]
    .map(r => { const [name, c] = r.split("#"); return { name: name!, color: `#${c}` }; });

const profile: ProfileCard = {
    ...head, bannerUrl: null, bio: "Building things after midnight. Ask me about bots.",
    accountCreated: new Date("2021-03-04"), joinedServer: new Date("2024-01-12"),
    streakTier: "fire11-30", streakDays: 12, topCombo: true, topStreak: true,
    message: { level: 24, progress: 1240, needed: 2000 }, voice: { level: 17, progress: 560, needed: 1480 }, voiceXpEarned: 18300,
    totalXp: 48920, rank: 7, streakBest: 31, combo: { value: "84", sub: "Live with @nadia" }, points: 3450, pointsRank: 12,
    voiceSeconds: 126 * 3600 + 40 * 60, voiceWeekSeconds: 8 * 3600 + 15 * 60, roles: [...roles, ...roles.slice(0, 5)],
};
const staff: StaffCard = { ...head, roles, punishmentLevel: 34, levelName: "Warning", activePunishments: 1, totalRecords: 6, notes: 3 };
const history: HistoryCard = {
    ...head, punishmentLevel: 34, totalRecords: 6, activeRecords: 1, totalNotes: 3,
    records: [
        { type: "mute", reason: "Spamming links in #general", meta: "#42 · by @nadia · Dec 9, 2026 · 24h", status: "active" },
        { type: "warn", reason: "Off-topic posts in #help", meta: "#38 · by @yacine · Nov 28, 2026", status: "expired" },
        { type: "mute", reason: "Mic spam in voice", meta: "#31 · by @nadia · Nov 3, 2026 · 2h", status: "expired" },
        { type: "warn", reason: "Ignored channel rules after reminder", meta: "#24 · by @sara · Oct 15, 2026", status: "expired" },
        { type: "warn", reason: "Self-promotion", meta: "#17 · by @yacine · Sep 30, 2026", status: "removed" },
        { type: "kick", reason: "Joined with an alt account", meta: "#09 · by @sara · Sep 2, 2026", status: "expired" },
    ],
    notes: [
        { text: "Talked in DM about the spam. Agreed to slow down and use #links.", meta: "by @nadia · Dec 9, 2026" },
        { text: "Very helpful in #help lately. Good candidate for the Mentor role.", meta: "by @sara · Nov 20, 2026" },
        { text: "Same person as @amine_old. Old account left the server.", meta: "by @yacine · Oct 2, 2026" },
    ],
};

writeFileSync(path.join(out, "profile-public.png"), await renderProfileCard(profile, false));
writeFileSync(path.join(out, "profile-private.png"), await renderProfileCard(profile, true));
writeFileSync(path.join(out, "profile-staff.png"), await renderStaffCard(staff));
writeFileSync(path.join(out, "profile-history.png"), await renderHistoryCard(history));
writeFileSync(path.join(out, "profile-history-empty.png"), await renderHistoryCard({ ...history, records: [], notes: [history.notes[0]!], totalRecords: 0, activeRecords: 0, totalNotes: 1 }));
console.log(`Drew 5 cards in ${out}`);
process.exit(0);
