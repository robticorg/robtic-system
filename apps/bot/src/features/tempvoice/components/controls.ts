import {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, PermissionFlagsBits, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder,
    type ButtonInteraction, type GuildMember, type ModalSubmitInteraction, type StringSelectMenuInteraction, type UserSelectMenuInteraction, type VoiceChannel,
} from "discord.js";
import type { ComponentHandler } from "@typings/command";
import { canUseControl, nameProblem, renameWaitMs, TV_ACTIONS, TV_LIMITS, type TvAction } from "@constants/temp-voice";
import { TempVoiceRepository, type ResolvedTempVoice } from "@database/repositories";
import type { ITempVoiceRoom } from "@database/models";
import { musicBotsInGuild, pickBot, pickProblem } from "@core/music";
import { L } from "@utils";
import { TV_PREFIX } from "../utils/board";
import { applyOverwrites, closeRoom, isRoomChannel, setOwner } from "../functions/rooms";
import { tvLog } from "../functions/log";

// The board's controls (Documents/temp_voice.md §4). Each press finds the room it's for: the one the person is in,
// or the room whose chat holds this board. A fixed board serves only rooms of a hub that uses it. Only the owner and
// the staff role may use a control (Claim: someone in the room once the owner left). Every answer is private.

type AnyI = ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction | ModalSubmitInteraction;
interface Ctx { member: GuildMember; channel: VoiceChannel; room: ITempVoiceRoom; s: ResolvedTempVoice; isStaff: boolean }

const reply = (i: AnyI, content: string) => (i.deferred || i.replied
    ? i.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } })
    : i.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } }));

const BITRATES = [8, 32, 64, 96, 128, 256, 384];
const REGIONS: [string, string][] = [["auto", "Automatic"], ["brazil", "Brazil"], ["hongkong", "Hong Kong"], ["india", "India"], ["japan", "Japan"], ["rotterdam", "Rotterdam"], ["singapore", "Singapore"], ["south-korea", "South Korea"], ["southafrica", "South Africa"], ["sydney", "Sydney"], ["us-central", "US Central"], ["us-east", "US East"], ["us-south", "US South"], ["us-west", "US West"]];

/** The room this press is for and who's pressing, or the answer that refuses it. */
async function contextOf(i: AnyI, action: TvAction): Promise<Ctx | null> {
    if (!i.inCachedGuild()) return null;
    const member = i.member;
    const s = await TempVoiceRepository.settings(i.guildId);
    if (!s) { await reply(i, L("Temp voice isn't set up on this server.", "الغرف المؤقتة غير مفعّلة في هذا السيرفر.")); return null; }
    const voiceId = member.voice.channelId;
    let room = isRoomChannel(voiceId) ? await TempVoiceRepository.room(voiceId!) : null;
    if (!room && isRoomChannel(i.channelId)) room = await TempVoiceRepository.room(i.channelId!);
    if (!room) { await reply(i, L("Join your room first, then use the board.", "ادخل غرفتك أول، بعدين استخدم اللوحة.")); return null; }
    const hub = s.hubs.find((h) => h.id === room!.hubId);
    if (i.channelId !== room.channelId && !(hub?.boardPlacement === "fixed" && hub.boardChannelId === i.channelId)) {
        await reply(i, L("This board is for another hub's rooms. Use your room's board.", "هذه اللوحة لغرف قناة إنشاء ثانية. استخدم لوحة غرفتك."));
        return null;
    }
    const channel = i.guild.channels.cache.get(room.channelId) as VoiceChannel | undefined;
    if (!channel) { await reply(i, L("That room is gone.", "الغرفة انحذفت.")); return null; }
    const isStaff = Boolean(s.rules.staffRoleId && member.roles.cache.has(s.rules.staffRoleId)) || member.permissions.has(PermissionFlagsBits.Administrator);
    const why = canUseControl({
        action, userId: member.id, ownerId: room.ownerId, isStaff, ownerInRoom: channel.members.has(room.ownerId), inRoom: voiceId === room.channelId,
        shown: Boolean(s.board.controls.items[action]?.shown) && (action !== "music" || hub?.music !== false),
    });
    if (why) { await reply(i, L(why, arabic(why))); return null; }
    return { member, channel, room, s, isStaff };
}

const AR: Record<string, string> = {
    "That control is turned off on this server.": "هذا الزر معطّل في هذا السيرفر.",
    "It's already your room.": "الغرفة لك أصلًا.",
    "Join the room first.": "ادخل الغرفة أول.",
    "The owner is still in the room.": "المالك لسه موجود بالغرفة.",
    "Only the room's owner can do that.": "بس مالك الغرفة يقدر يسوي هذا.",
    "The name can't be empty.": "الاسم ما يصير يكون فاضي.",
    "That name has a word this server doesn't allow.": "الاسم فيه كلمة ممنوعة في هذا السيرفر.",
};
const arabic = (en: string) => AR[en] ?? en;

/** Saves part of the owner's remembered settings, when the server remembers them. */
async function remember(ctx: Ctx, set: Record<string, unknown>): Promise<void> {
    if (ctx.s.rules.remember && ctx.member.id === ctx.room.ownerId) await TempVoiceRepository.savePref(ctx.channel.guild.id, ctx.room.ownerId, set);
}

const CHANGE: Record<"locked" | "hidden" | "chatLocked", [string, string]> = { locked: ["locked", "unlocked"], hidden: ["hidden", "shown"], chatLocked: ["chatLocked", "chatUnlocked"] };

async function toggle(i: AnyI, ctx: Ctx, key: "locked" | "hidden" | "chatLocked", on: [string, string], off: [string, string]) {
    const value = !ctx.room[key];
    const room = (await TempVoiceRepository.update(ctx.room.channelId, { [key]: value })) ?? ctx.room;
    await applyOverwrites(ctx.channel, room, ctx.s).catch(() => null);
    tvLog(ctx.channel.guild, "tempvoice_privacy", ctx.channel, ctx.member, { change: CHANGE[key][value ? 0 : 1] });
    await remember(ctx, { [key]: value });
    await reply(i, value ? L(...on) : L(...off));
}

function modal(action: "rename" | "limit" | "status", current: string) {
    const input = new TextInputBuilder().setCustomId("value").setStyle(TextInputStyle.Short).setRequired(action !== "status");
    let title = "";
    let label = "";
    if (action === "rename") { title = L("Rename the room", "تغيير اسم الغرفة"); label = L("Room name", "اسم الغرفة"); input.setMaxLength(TV_LIMITS.name).setValue(current.slice(0, TV_LIMITS.name)); }
    if (action === "limit") { title = L("User limit", "حد الأعضاء"); label = L("0 to 99 (0 = no limit)", "من 0 إلى 99 (0 = بلا حد)"); input.setMaxLength(2).setValue(current); }
    if (action === "status") { title = L("Voice status", "حالة الروم"); label = L("Shown under the room's name", "يظهر تحت اسم الغرفة"); input.setMaxLength(500); }
    return new ModalBuilder().setCustomId(`${TV_PREFIX}modal:${action}`).setTitle(title).addLabelComponents(new LabelBuilder().setLabel(label).setTextInputComponent(input));
}

const pickRow = (action: string, placeholder: string) => new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId(`${TV_PREFIX}pick:${action}`).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1));

/** One control, from a button or the menu. */
async function runControl(i: ButtonInteraction | StringSelectMenuInteraction, action: TvAction) {
    const ctx = await contextOf(i, action);
    if (!ctx) return;
    const { room, channel } = ctx;
    switch (action) {
        case "rename": return i.showModal(modal("rename", channel.name));
        case "limit": return i.showModal(modal("limit", String(channel.userLimit)));
        case "status": return i.showModal(modal("status", ""));
        case "bitrate": {
            const max = channel.guild.maximumBitrate / 1000;
            const menu = new StringSelectMenuBuilder().setCustomId(`${TV_PREFIX}set:bitrate`).setPlaceholder(L(`Now ${channel.bitrate / 1000} kbps`, `الحالي ${channel.bitrate / 1000} kbps`))
                .addOptions(BITRATES.filter((b) => b <= max).map((b) => ({ label: `${b} kbps`, value: String(b) })));
            return i.reply({ components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], flags: MessageFlags.Ephemeral });
        }
        case "region": {
            const menu = new StringSelectMenuBuilder().setCustomId(`${TV_PREFIX}set:region`).setPlaceholder(L("Voice region", "منطقة الصوت")).addOptions(REGIONS.map(([v, n]) => ({ label: n, value: v })));
            return i.reply({ components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], flags: MessageFlags.Ephemeral });
        }
        case "lock": return toggle(i, ctx, "locked", ["<:padlock:1578748892571508776> Locked: only trusted people can join.", "<:padlock:1578748892571508776> انقفلت: بس الموثوقين يقدرون يدخلون."], ["<:padlockunlocked:1578748903275102351> Unlocked: anyone can join.", "<:padlockunlocked:1578748903275102351> انفتحت: أي أحد يقدر يدخل."]);
        case "hide": return toggle(i, ctx, "hidden", ["<:hide:1578748740997615748> Hidden: only trusted people can see it.", "<:hide:1578748740997615748> مخفية: بس الموثوقين يشوفونها."], ["<:view:1578749096066551858> Visible again.", "<:view:1578749096066551858> صارت ظاهرة."]);
        case "chat": return toggle(i, ctx, "chatLocked", ["<:lock:1578748860254388305> Chat locked: only you and trusted people can write.", "<:lock:1578748860254388305> الشات انقفل: بس أنت والموثوقين تكتبون."], ["<:message:1578748878294089808> Chat open.", "<:message:1578748878294089808> الشات مفتوح."]);
        case "trust": return i.reply({ content: L("Who? Picking someone already trusted untrusts them.", "مين؟ إذا اخترت شخص موثوق ينشال من الموثوقين."), components: [pickRow("trust", L("Pick a member", "اختر عضو"))], flags: MessageFlags.Ephemeral });
        case "block": return i.reply({ content: L("Who? Picking someone already blocked unblocks them.", "مين؟ إذا اخترت شخص محظور ينفك حظره."), components: [pickRow("block", L("Pick a member", "اختر عضو"))], flags: MessageFlags.Ephemeral });
        case "invite": return i.reply({ components: [pickRow("invite", L("Who to invite", "مين تدعو"))], flags: MessageFlags.Ephemeral });
        case "kick":
        case "transfer": {
            const people = channel.members.filter((m) => !m.user.bot && m.id !== room.ownerId);
            if (!people.size) return reply(i, L("Nobody else is in the room.", "ما فيه أحد ثاني بالغرفة."));
            const menu = new StringSelectMenuBuilder().setCustomId(`${TV_PREFIX}people:${action}`).setPlaceholder(action === "kick" ? L("Who to kick", "مين تطرد") : L("Give the room to", "عطِ الغرفة لـ"))
                .addOptions(people.first(25).map((m) => ({ label: m.displayName.slice(0, 100), description: `@${m.user.username}`.slice(0, 100), value: m.id })));
            return i.reply({ components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], flags: MessageFlags.Ephemeral });
        }
        case "claim": {
            await setOwner(channel, room, ctx.member, ctx.s, { kind: "claim", by: ctx.member });
            return reply(i, L("👑 The room is yours now.", "👑 الغرفة صارت لك."));
        }
        case "delete": {
            const yes = new ButtonBuilder().setCustomId(`${TV_PREFIX}confirm:delete`).setStyle(ButtonStyle.Danger).setLabel(L("Yes, delete it", "إيه، احذفها"));
            return i.reply({ content: L("Delete this room? Everyone in it is disconnected.", "تحذف الغرفة؟ كل اللي فيها بينفصلون."), components: [new ActionRowBuilder<ButtonBuilder>().addComponents(yes)], flags: MessageFlags.Ephemeral });
        }
        case "reset": {
            await TempVoiceRepository.resetPref(channel.guild.id, ctx.member.id);
            return reply(i, L("<:replay:1578748909465903195> Forgot your saved settings: your next room starts fresh.", "<:replay:1578748909465903195> نسيت إعداداتك المحفوظة: غرفتك الجاية تبدأ من جديد."));
        }
        case "music": {
            const bots = musicBotsInGuild(channel.guild.id);
            const pick = pickBot(bots, channel.id, { starting: true });
            if (!pick.ok) return reply(i, pickProblem(pick.reason, bots));
            if (pick.bot.connectedChannelId === channel.id) return reply(i, L("A music bot is already here: play with the music commands in this chat.", "فيه بوت موسيقى هنا: شغّل بأوامر الموسيقى في هذا الشات."));
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            // The room may be locked or hidden: let the bot in first.
            await channel.permissionOverwrites.edit(pick.bot.settings.botId, { Connect: true, ViewChannel: true, Speak: true }).catch(() => null);
            const ok = await pick.bot.join(channel.id).then(() => true, () => false);
            return i.editReply(ok ? L("🎵 A music bot joined: play songs with the music commands in this chat.", "🎵 دخل بوت موسيقى: شغّل الأغاني بأوامر الموسيقى في هذا الشات.") : L("The music bot couldn't join. Try again in a moment.", "بوت الموسيقى ما قدر يدخل. جرّب بعد لحظة."));
        }
    }
}

export const tvButtonHandler: ComponentHandler<ButtonInteraction> = {
    customId: new RegExp(`^${TV_PREFIX}(${TV_ACTIONS.join("|")})$`),
    run: (i: ButtonInteraction) => runControl(i, i.customId.slice(TV_PREFIX.length) as TvAction),
};

export const tvMenuHandler: ComponentHandler<StringSelectMenuInteraction> = {
    customId: `${TV_PREFIX}menu`,
    run: async (i: StringSelectMenuInteraction) => {
        const action = i.values[0] as TvAction;
        if (!TV_ACTIONS.includes(action)) return;
        return runControl(i, action);
    },
};

export const tvModalHandler: ComponentHandler<ModalSubmitInteraction> = {
    customId: new RegExp(`^${TV_PREFIX}modal:(rename|limit|status)$`),
    run: async (i: ModalSubmitInteraction) => {
        const action = i.customId.split(":")[2] as "rename" | "limit" | "status";
        const ctx = await contextOf(i, action);
        if (!ctx) return;
        const value = i.fields.getTextInputValue("value").trim();
        if (action === "rename") {
            const problem = nameProblem(value, ctx.s.rules.bannedWords);
            if (problem) return reply(i, L(problem, arabic(problem)));
            const wait = renameWaitMs(ctx.room.renames, Date.now());
            if (wait > 0) { const min = Math.ceil(wait / 60_000); return reply(i, L(`Discord allows 2 renames every 10 minutes. You can rename again in ${min} min.`, `ديسكورد يسمح بتغيير الاسم مرتين كل 10 دقايق. تقدر تغيره بعد ${min} دقيقة.`)); }
            const ok = await ctx.channel.setName(value.slice(0, TV_LIMITS.name), "Temp voice: renamed by its owner").then(() => true, () => false);
            if (!ok) return reply(i, L("Couldn't rename the room right now.", "ما قدرت أغير اسم الغرفة الحين."));
            tvLog(ctx.channel.guild, "tempvoice_rename", ctx.channel, ctx.member, { name: value, from: ctx.room.name });
            await TempVoiceRepository.update(ctx.room.channelId, { name: value, renames: [...ctx.room.renames.filter((t) => Date.now() - t < 600_000), Date.now()] });
            await remember(ctx, { name: value });
            return reply(i, L(`<:edit:1578748411711201443> Renamed to **${value}**.`, `<:edit:1578748411711201443> صار اسمها **${value}**.`));
        }
        if (action === "limit") {
            const n = Number(value);
            if (!Number.isInteger(n) || n < 0 || n > TV_LIMITS.userLimit) return reply(i, L("Write a number from 0 to 99.", "اكتب رقم من 0 إلى 99."));
            await ctx.channel.setUserLimit(n, "Temp voice: limit set by its owner").catch(() => null);
            await remember(ctx, { limit: n });
            return reply(i, n ? L(`<:group:1578741523703537664> Up to ${n} people.`, `<:group:1578741523703537664> الحد ${n} أشخاص.`) : L("<:group:1578741523703537664> No limit.", "<:group:1578741523703537664> بلا حد."));
        }
        await i.client.rest.put(`/channels/${ctx.channel.id}/voice-status`, { body: { status: value } }).catch(() => null);
        return reply(i, value ? L("<:message:1578748878294089808> Status set.", "<:message:1578748878294089808> تم تعيين الحالة.") : L("<:message:1578748878294089808> Status cleared.", "<:message:1578748878294089808> انمسحت الحالة."));
    },
};

export const tvSetHandler: ComponentHandler<StringSelectMenuInteraction> = {
    customId: new RegExp(`^${TV_PREFIX}set:(bitrate|region)$`),
    run: async (i: StringSelectMenuInteraction) => {
        const action = i.customId.split(":")[2] as "bitrate" | "region";
        const ctx = await contextOf(i, action);
        if (!ctx) return;
        const v = i.values[0]!;
        if (action === "bitrate") {
            await ctx.channel.setBitrate(Math.min(Number(v) * 1000, ctx.channel.guild.maximumBitrate), "Temp voice: bitrate set by its owner").catch(() => null);
            return i.update({ content: L(`<:setting:1578749030282821693> Bitrate ${v} kbps.`, `<:setting:1578749030282821693> الجودة ${v} kbps.`), components: [] });
        }
        await ctx.channel.setRTCRegion(v === "auto" ? null : v, "Temp voice: region set by its owner").catch(() => null);
        return i.update({ content: L(`<:location:1578748858266026025> Region: ${REGIONS.find(([k]) => k === v)?.[1] ?? v}.`, `<:location:1578748858266026025> المنطقة: ${REGIONS.find(([k]) => k === v)?.[1] ?? v}.`), components: [] });
    },
};

export const tvPickHandler: ComponentHandler<UserSelectMenuInteraction> = {
    customId: new RegExp(`^${TV_PREFIX}pick:(trust|block|invite)$`),
    run: async (i: UserSelectMenuInteraction) => {
        const action = i.customId.split(":")[2] as "trust" | "block" | "invite";
        const ctx = await contextOf(i, action);
        if (!ctx) return;
        const target = i.users.first();
        if (!target || target.bot || target.id === ctx.room.ownerId) return i.update({ content: L("Pick someone else.", "اختر شخص ثاني."), components: [] });
        const { room } = ctx;
        let trusted = [...room.trusted];
        let blocked = [...room.blocked];
        let text = "";
        const wasBlocked = room.blocked.includes(target.id);
        if (action === "trust") {
            if (trusted.includes(target.id)) { trusted = trusted.filter((x) => x !== target.id); text = L(`<@${target.id}> isn't trusted any more.`, `<@${target.id}> ما عاد موثوق.`); }
            else { trusted.push(target.id); blocked = blocked.filter((x) => x !== target.id); text = L(`<:success:1578749069147504650> <@${target.id}> is trusted: they can join even when it's locked.`, `<:success:1578749069147504650> <@${target.id}> صار موثوق: يقدر يدخل حتى لو مقفلة.`); }
        } else if (action === "block") {
            if (blocked.includes(target.id)) { blocked = blocked.filter((x) => x !== target.id); text = L(`<@${target.id}> is unblocked.`, `<@${target.id}> انفك حظره.`); }
            else {
                blocked.push(target.id); trusted = trusted.filter((x) => x !== target.id);
                await ctx.channel.members.get(target.id)?.voice.disconnect("Temp voice: blocked by the owner").catch(() => null);
                text = L(`<:block:1578748683791503390> <@${target.id}> is blocked from this room.`, `<:block:1578748683791503390> <@${target.id}> انحظر من الغرفة.`);
            }
        } else {
            if (!trusted.includes(target.id)) trusted.push(target.id);
            blocked = blocked.filter((x) => x !== target.id);
            await ctx.channel.send({ content: L(`<:message:1578748878294089808> <@${target.id}>, <@${room.ownerId}> invited you to this room.`, `<:message:1578748878294089808> <@${target.id}>، <@${room.ownerId}> دعاك لهذه الغرفة.`), allowedMentions: { users: [target.id] } }).catch(() => null);
            text = L(`<:message:1578748878294089808> Invited <@${target.id}>: they can join even when it's locked.`, `<:message:1578748878294089808> دعيت <@${target.id}>: يقدر يدخل حتى لو مقفلة.`);
        }
        const next = (await TempVoiceRepository.update(room.channelId, { trusted, blocked })) ?? room;
        if (action === "block") tvLog(ctx.channel.guild, "tempvoice_block", ctx.channel, ctx.member, { member: target.id, blocked: !wasBlocked });
        await applyOverwrites(ctx.channel, next, ctx.s).catch(() => null);
        await remember(ctx, { trusted, blocked });
        return i.update({ content: text, components: [], allowedMentions: { parse: [] } });
    },
};

export const tvPeopleHandler: ComponentHandler<StringSelectMenuInteraction> = {
    customId: new RegExp(`^${TV_PREFIX}people:(kick|transfer)$`),
    run: async (i: StringSelectMenuInteraction) => {
        const action = i.customId.split(":")[2] as "kick" | "transfer";
        const ctx = await contextOf(i, action);
        if (!ctx) return;
        const target = ctx.channel.members.get(i.values[0]!);
        if (!target) return i.update({ content: L("They already left the room.", "طلع من الغرفة."), components: [] });
        if (action === "kick") {
            await target.voice.disconnect("Temp voice: kicked by the owner").catch(() => null);
            tvLog(ctx.channel.guild, "tempvoice_kick", ctx.channel, ctx.member, { member: target.id });
            return i.update({ content: L(`<:userremove:1578741536047374497> Kicked <@${target.id}>.`, `<:userremove:1578741536047374497> طردت <@${target.id}>.`), components: [], allowedMentions: { parse: [] } });
        }
        await setOwner(ctx.channel, ctx.room, target, ctx.s, { kind: "transfer", by: ctx.member });
        return i.update({ content: L(`<:replay:1578748909465903195> The room is <@${target.id}>'s now.`, `<:replay:1578748909465903195> الغرفة صارت لـ <@${target.id}>.`), components: [], allowedMentions: { parse: [] } });
    },
};

export const tvConfirmHandler: ComponentHandler<ButtonInteraction> = {
    customId: `${TV_PREFIX}confirm:delete`,
    run: async (i: ButtonInteraction) => {
        const ctx = await contextOf(i, "delete");
        if (!ctx) return;
        await i.update({ content: L("<:trash:1578749078475636797> Deleting the room…", "<:trash:1578749078475636797> جاري حذف الغرفة…"), components: [] }).catch(() => null);
        await closeRoom(ctx.channel.guild, ctx.channel.id, ctx.s, "owner", ctx.member);
    },
};
