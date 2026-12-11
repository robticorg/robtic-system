import path from "node:path";
import { createCanvas, loadImage, type Canvas, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import { formatVoiceDuration } from "@bot/features/voice/utils/format-duration";
import { PROFILE_SLOTS, type Slot } from "./card-slots";
import { shortDate, type HistoryCard, type ProfileCard, type ProfileHead, type RoleChip, type StaffCard } from "./profile-data";

// The /profile cards: the designer's templates (images/profile, from Canvas/Templates) with each value drawn in its
// slot (card-slots.ts). The templates already carry every fixed label and box, so this only draws what changes.

const W = 1280;
const H = 720;
const FONT = `"Noto Sans", "Noto Sans Arabic", "Segoe UI", Arial, sans-serif`;
const TEXT = "rgb(237, 238, 240)";
const MUTED = "rgb(154, 157, 166)";
const BG = "#111216";
const GOLD = "rgb(233, 196, 106)";
const ORANGE = "rgb(240, 138, 75)";
const RED = "rgb(242, 119, 123)";
const GREEN = "rgb(76, 195, 138)";

type Card = keyof typeof PROFILE_SLOTS;

const templates = new Map<string, Promise<Image>>();
const asset = (...parts: string[]) => path.join(process.cwd(), "images", ...parts);
function image(file: string): Promise<Image> {
    let p = templates.get(file);
    if (!p) {
        p = loadImage(file);
        templates.set(file, p);
        p.catch(() => templates.delete(file));
    }
    return p;
}

async function remote(url: string | null): Promise<Image | null> {
    if (!url) return null;
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
        if (!res.ok) return null;
        return await loadImage(Buffer.from(await res.arrayBuffer()));
    } catch {
        return null;
    }
}

const font = (size: number, weight = 400) => `${weight} ${size}px ${FONT}`;
const num = (n: number) => Math.round(n).toLocaleString("en-US");

/** Cuts the text with "…" so it fits `max` pixels at the current font. */
function fit(ctx: SKRSContext2D, text: string, max: number): string {
    if (ctx.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
}

interface TextOpts {
    size?: number;
    weight?: number;
    color?: string;
    align?: "left" | "right" | "center";
    /** Overrides the slot's width as the room the text may take. */
    max?: number;
}

/** Draws text in a slot, vertically centred in it. Returns the drawn width. */
function text(ctx: SKRSContext2D, value: string, s: Slot, o: TextOpts = {}): number {
    ctx.font = font(o.size ?? s.fontSize ?? 14, o.weight ?? s.fontWeight ?? 400);
    ctx.fillStyle = o.color ?? s.color ?? TEXT;
    ctx.textBaseline = "middle";
    const align = o.align ?? "left";
    ctx.textAlign = align;
    const shown = fit(ctx, value, o.max ?? s.w);
    const x = align === "right" ? s.x + s.w : align === "center" ? s.x + s.w / 2 : s.x;
    ctx.fillText(shown, x, s.y + s.h / 2);
    return ctx.measureText(shown).width;
}

function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number, fill: string): void {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
}

const alpha = (rgb: string, a: number) => rgb.replace(/^rgb\(/, "rgba(").replace(/\)$/, `, ${a})`);

function circleImage(ctx: SKRSContext2D, img: Image | null, cx: number, cy: number, r: number): void {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (img) ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    else { ctx.fillStyle = "#23252b"; ctx.fill(); }
    ctx.restore();
}

/** The accent ring, a thin gap, then the avatar (ring and avatar slots from the design). */
async function avatar(ctx: SKRSContext2D, h: ProfileHead, ring: Slot, pic: Slot): Promise<void> {
    const cx = ring.x + ring.w / 2, cy = ring.y + ring.h / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, ring.w / 2, 0, Math.PI * 2);
    ctx.fillStyle = h.accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, ring.w / 2 - 4, 0, Math.PI * 2);
    ctx.fillStyle = BG;
    ctx.fill();
    circleImage(ctx, await remote(h.avatarUrl), pic.x + pic.w / 2, pic.y + pic.h / 2, pic.w / 2);
}

function bar(ctx: SKRSContext2D, s: Slot, progress: number, color: string): void {
    const p = Math.max(0, Math.min(1, progress));
    if (p <= 0) return;
    roundRect(ctx, s.x, s.y, Math.max(s.h, s.w * p), s.h, s.radius ?? s.h / 2, color);
}

function lockIcon(ctx: SKRSContext2D, x: number, y: number, size: number, color: string): void {
    const u = size / 24;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * u;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.roundRect(5 * u, 11 * u, 14 * u, 10 * u, 2 * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8 * u, 11 * u);
    ctx.lineTo(8 * u, 7 * u);
    ctx.arc(12 * u, 7 * u, 4 * u, Math.PI, 0);
    ctx.lineTo(16 * u, 11 * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12 * u, 16 * u, 1.2 * u, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
}

function crownIcon(ctx: SKRSContext2D, x: number, y: number, size: number): void {
    const u = size / 24;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2 * u;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(3 * u, 18 * u);
    ctx.lineTo(3 * u, 7 * u);
    ctx.lineTo(8.5 * u, 12 * u);
    ctx.lineTo(12 * u, 5 * u);
    ctx.lineTo(15.5 * u, 12 * u);
    ctx.lineTo(21 * u, 7 * u);
    ctx.lineTo(21 * u, 18 * u);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
}

/** A badge pill (icon + label) starting at x; returns its width. */
async function badge(ctx: SKRSContext2D, x: number, s: Slot, label: string, icon: "crown" | string): Promise<number> {
    ctx.font = font(s.fontSize ?? 13, 600);
    const iconSize = 14;
    const w = 10 + iconSize + 6 + ctx.measureText(label).width + 10;
    roundRect(ctx, x, s.y, w, s.h, s.h / 2, "rgba(255, 255, 255, 0.07)");
    const iy = s.y + (s.h - iconSize) / 2;
    if (icon === "crown") crownIcon(ctx, x + 10, iy, iconSize);
    else {
        const img = await image(icon).catch(() => null);
        if (img) ctx.drawImage(img, x + 10, iy, iconSize, iconSize);
    }
    ctx.fillStyle = s.color ?? TEXT;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + 10 + iconSize + 6, s.y + s.h / 2);
    return w;
}

/** One role chip (dot + name); returns its width. */
function chip(ctx: SKRSContext2D, role: RoleChip, x: number, y: number, h: number, size: number, measureOnly = false): number {
    ctx.font = font(size, 500);
    const w = 22 + ctx.measureText(role.name).width + 10;
    if (measureOnly) return w;
    roundRect(ctx, x, y, w, h, 6, "rgba(255, 255, 255, 0.06)");
    ctx.beginPath();
    ctx.arc(x + 12, y + h / 2, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = role.color ?? MUTED;
    ctx.fill();
    ctx.fillStyle = TEXT;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(role.name, x + 22, y + h / 2);
    return w;
}

function canvasFor(): { canvas: Canvas; ctx: SKRSContext2D } {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    return { canvas, ctx };
}

/** The public card, or the private one (stats and roles hidden) when someone else views a private profile. */
export async function renderProfileCard(p: ProfileCard, isPrivate: boolean): Promise<Buffer> {
    const card: Card = isPrivate ? "profile-private" : "profile-public";
    const S = PROFILE_SLOTS[card] as unknown as Record<string, Slot>;
    const { canvas, ctx } = canvasFor();
    ctx.drawImage(await image(asset("profile", `${card}.png`)), 0, 0, W, H);

    // Banner (cover), then the accent line under it.
    const banner = await remote(p.bannerUrl);
    if (banner) {
        const b = S.banner!;
        const k = Math.max(b.w / banner.width, b.h / banner.height);
        const dw = banner.width * k, dh = banner.height * k;
        ctx.save();
        ctx.beginPath();
        ctx.rect(b.x, b.y, b.w, b.h);
        ctx.clip();
        ctx.drawImage(banner, b.x + (b.w - dw) / 2, b.y + (b.h - dh) / 2, dw, dh);
        ctx.restore();
    }
    const accent = S.accentBar!;
    ctx.fillStyle = p.accent;
    ctx.fillRect(accent.x, accent.y, accent.w, accent.h);
    await avatar(ctx, p, S.avatarRing!, S.avatar!);

    // Name (with the lock on a private card), @username, badges, bio, dates.
    const nameSlot = { ...S.displayName!, w: 822 };
    const nameWidth = text(ctx, p.displayName, nameSlot, { max: isPrivate ? 780 : 822 });
    if (isPrivate) lockIcon(ctx, nameSlot.x + nameWidth + 12, S.privateLock!.y, S.privateLock!.w, MUTED);

    const userWidth = text(ctx, `@${p.username}`, S.username!, { max: 300 });
    let bx = S.username!.x + userWidth + 10;
    const bs = S["badge.streak"]!;
    if (p.streakTier) bx += (await badge(ctx, bx, bs, `${p.streakDays}-day streak`, asset("streak", `${p.streakTier}.png`))) + 9;
    if (p.topCombo) bx += (await badge(ctx, bx, bs, "Top combo", "crown")) + 9;
    if (p.topStreak) await badge(ctx, bx, bs, "Top streak", "crown");
    if (p.bio) text(ctx, p.bio.replace(/\s+/g, " "), S.bio!);
    text(ctx, shortDate(p.accountCreated), S.accountCreated!, { max: 130 });
    text(ctx, p.joinedServer ? shortDate(p.joinedServer) : "Not in server", S.joinedServer!, { max: 130 });

    // Levels.
    text(ctx, `Lv. ${p.message.level}`, S.messageLevel!, { align: "right", max: 120 });
    text(ctx, `Lv. ${p.voice.level}`, S.voiceLevel!, { align: "right", max: 120 });
    bar(ctx, S.messageBar!, p.message.needed > 0 ? p.message.progress / p.message.needed : 0, p.accent);
    bar(ctx, S.voiceBar!, p.voice.needed > 0 ? p.voice.progress / p.voice.needed : 0, p.accent);
    text(ctx, `${num(p.message.progress)} / ${num(p.message.needed)} XP`, S.messageXp!, { max: 300 });
    text(ctx, `${num(p.voice.progress)} / ${num(p.voice.needed)} XP`, S.voiceXp!, { max: 260 });
    text(ctx, `${num(p.voiceXpEarned)} XP earned in voice`, S.voiceXpEarned!, { align: "right", max: 260 });

    if (isPrivate) return canvas.encode("png");

    // Stats row.
    const col = { max: 165 };
    text(ctx, num(p.totalXp), S.totalXp!, col);
    text(ctx, p.rank > 0 ? `#${p.rank}` : "—", S.rank!, col);
    text(ctx, `${p.streakDays}d`, S.streak!, col);
    text(ctx, `(Best: ${p.streakBest}d)`, S.streakBest!, col);
    text(ctx, p.combo.value, S.combo!, col);
    text(ctx, p.combo.sub, S.comboSub!, col);
    text(ctx, num(p.points), S.points!, col);
    text(ctx, p.pointsRank > 0 ? `(#${p.pointsRank})` : "(Unranked)", S.pointsRank!, col);
    text(ctx, formatVoiceDuration(p.voiceSeconds), S.voiceTime!, col);
    text(ctx, `${formatVoiceDuration(p.voiceWeekSeconds)} this week`, S.voiceWeek!, col);

    // Top roles: as many chips as fit on the line, then "+N more".
    const r = S.roles!;
    const h = r.chipHeight ?? 24;
    let x = r.x;
    let shown = 0;
    for (const role of p.roles) {
        const w = chip(ctx, role, 0, 0, h, r.fontSize ?? 13, true);
        const left = p.roles.length - shown - 1;
        if (x + w + (left > 0 ? 90 : 0) > r.x + r.w) break;
        x += chip(ctx, role, x, r.y, h, r.fontSize ?? 13) + 10;
        shown++;
    }
    if (p.roles.length === 0) text(ctx, "No roles", { x: r.x, y: r.y, w: 200, h }, { size: 13, color: MUTED });
    else if (shown < p.roles.length) text(ctx, `+${p.roles.length - shown} more`, { x, y: r.y, w: 120, h }, { size: 13, color: MUTED });

    return canvas.encode("png");
}

/** Punishment level colour on the scale: green under 20, then yellow, orange and red. */
function levelColor(level: number): string {
    if (level <= 0) return MUTED;
    if (level < 20) return GREEN;
    if (level < 40) return GOLD;
    if (level < 60) return ORANGE;
    return RED;
}

async function staffHead(ctx: SKRSContext2D, S: Record<string, Slot>, h: ProfileHead): Promise<void> {
    const accent = S.accentBar!;
    ctx.fillStyle = h.accent;
    ctx.fillRect(accent.x, accent.y, accent.w, accent.h);
    await avatar(ctx, h, S.avatarRing!, S.avatar!);
    text(ctx, h.displayName, S.displayName!);
}

/** Staff view: roles and this server's moderation standing. */
export async function renderStaffCard(p: StaffCard): Promise<Buffer> {
    const S = PROFILE_SLOTS["profile-staff"] as unknown as Record<string, Slot>;
    const { canvas, ctx } = canvasFor();
    ctx.drawImage(await image(asset("profile", "profile-staff.png")), 0, 0, W, H);
    await staffHead(ctx, S, p);
    text(ctx, `@${p.username}`, S.username!);

    // Roles, wrapped into rows.
    const r = S.roles!;
    const h = r.chipHeight ?? 28;
    let x = r.x, y = r.y;
    for (const role of p.roles) {
        const w = chip(ctx, role, 0, 0, h, r.fontSize ?? 13, true);
        if (x + w > r.x + r.w) { x = r.x; y += h + 8; }
        if (y + h > r.y + r.h + 120) break;
        x += chip(ctx, role, x, y, h, r.fontSize ?? 13) + 8;
    }
    if (p.roles.length === 0) text(ctx, "No roles", { x: r.x, y: r.y, w: 200, h }, { size: 13, color: MUTED });

    // Level: the number (shrinks for 100), the named step, and the marker on the scale.
    const color = levelColor(p.punishmentLevel);
    const lv = S.punishmentLevel!;
    text(ctx, String(p.punishmentLevel), { ...lv, w: 78 }, { color });
    const ns = S.punishmentName!;
    ctx.font = font(ns.fontSize ?? 13, ns.fontWeight ?? 600);
    const nameW = ctx.measureText(p.levelName).width + 20;
    roundRect(ctx, ns.x + ns.w - nameW, ns.y, nameW, ns.h, ns.h / 2, alpha(color, 0.15));
    text(ctx, p.levelName, { ...ns, x: ns.x + ns.w - nameW, w: nameW }, { color, align: "center" });
    const sc = S.punishmentScale!, mk = S.punishmentMarker!;
    const mx = sc.x + (sc.w * Math.max(0, Math.min(100, p.punishmentLevel))) / 100 - mk.w / 2;
    roundRect(ctx, Math.max(sc.x, Math.min(sc.x + sc.w - mk.w, mx)), mk.y, mk.w, mk.h, 2, mk.fill ?? TEXT);

    text(ctx, num(p.activePunishments), S.activePunishments!);
    text(ctx, num(p.totalRecords), S.totalRecords!);
    text(ctx, num(p.notes), S.notesCount!);
    return canvas.encode("png");
}

const TYPE_LOOK: Record<string, [string, string]> = {
    warn: ["Warn", GOLD],
    mute: ["Mute", ORANGE],
    tempban: ["Jail", ORANGE],
    kick: ["Kick", RED],
    ban: ["Ban", RED],
};

/** Splits text into at most `lines` lines that fit `max` pixels; the last is cut with "…". */
function wrap(ctx: SKRSContext2D, value: string, max: number, lines: number): string[] {
    const words = value.replace(/\s+/g, " ").trim().split(" ");
    const out: string[] = [];
    let line = "";
    for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width <= max || !line) { line = next; continue; }
        out.push(line);
        line = word;
        if (out.length === lines) break;
    }
    if (out.length < lines && line) out.push(line);
    if (out.length > lines) out.length = lines;
    const used = out.join(" ").split(" ").length;
    if (used < words.length) out[out.length - 1] = fit(ctx, `${out[out.length - 1]}…`, max);
    return out.map(l => fit(ctx, l, max));
}

/** History: this server's punishment records (newest 6) and staff notes (newest 3). */
export async function renderHistoryCard(p: HistoryCard): Promise<Buffer> {
    const S = PROFILE_SLOTS["profile-history"] as unknown as Record<string, Slot>;
    const { canvas, ctx } = canvasFor();
    ctx.drawImage(await image(asset("profile", "profile-history.png")), 0, 0, W, H);
    await staffHead(ctx, S, p);

    // "@user · Punishment level 34", the number in its colour.
    const sub = S.subtitle!;
    const lead = `@${p.username} · Punishment level `;
    const leadW = text(ctx, lead, sub, { max: 800 });
    text(ctx, String(p.punishmentLevel), { ...sub, x: sub.x + leadW + 2, w: 80 }, { weight: 700, color: levelColor(p.punishmentLevel) });

    const rc = S.recordsCount!;
    text(ctx, `${p.totalRecords} ${p.totalRecords === 1 ? "record" : "records"} · ${p.activeRecords} active`, { ...rc, x: 500, w: rc.x + rc.w - 500 }, { align: "right" });
    const nc = S.notesCount!;
    text(ctx, `${p.totalNotes} ${p.totalNotes === 1 ? "note" : "notes"}`, { ...nc, x: 1000, w: nc.x + nc.w - 1000 }, { align: "right" });

    // Records.
    if (p.records.length === 0) text(ctx, "No records on this server.", { x: 72, y: 214, w: 600, h: 23 }, { size: 14, color: MUTED });
    p.records.forEach((rec, i) => {
        const n = i + 1;
        const [label, color] = TYPE_LOOK[rec.type] ?? [rec.type, MUTED];
        const t = S[`record${n}.type`]!;
        roundRect(ctx, t.x, t.y, t.w, t.h, 6, alpha(color, 0.15));
        text(ctx, label, t, { color, align: "center" });
        text(ctx, rec.reason, S[`record${n}.reason`]!, { max: 480 });
        text(ctx, rec.meta, S[`record${n}.meta`]!, { max: 480 });
        const st = S[`record${n}.status`]!;
        const right = st.x + st.w;
        const statusText = rec.status[0]!.toUpperCase() + rec.status.slice(1);
        ctx.font = font(st.fontSize ?? 12, st.fontWeight ?? 500);
        const sw = ctx.measureText(statusText).width + 18;
        const active = rec.status === "active";
        roundRect(ctx, right - sw, st.y, sw, st.h, st.h / 2, active ? alpha(RED, 0.15) : "rgba(255, 255, 255, 0.06)");
        text(ctx, statusText, { ...st, x: right - sw, w: sw }, { align: "center", color: active ? RED : MUTED });
    });

    // Notes: the template draws three boxes; boxes with no note are painted over with the panel's own colour.
    const panel = ctx.getImageData(990, 600, 1, 1).data;
    const panelColor = `rgb(${panel[0]}, ${panel[1]}, ${panel[2]})`;
    for (let n = 1; n <= 3; n++) {
        const box = S[`note${n}.box`]!;
        const note = p.notes[n - 1];
        if (!note) {
            ctx.fillStyle = panelColor;
            ctx.fillRect(box.x - 1, box.y - 1, box.w + 2, box.h + 2);
            continue;
        }
        const t = S[`note${n}.text`]!;
        ctx.font = font(t.fontSize ?? 14, t.fontWeight ?? 400);
        const lines = wrap(ctx, note.text, t.w, t.h >= 40 ? 2 : 1);
        ctx.fillStyle = t.color ?? TEXT;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        lines.forEach((line, i) => ctx.fillText(line, t.x, t.y + i * 21));
        text(ctx, note.meta, S[`note${n}.meta`]!);
    }
    if (p.notes.length === 0) text(ctx, "No notes on this server.", { x: 779, y: 196, w: 429, h: 23 }, { size: 14, color: MUTED });

    return canvas.encode("png");
}

