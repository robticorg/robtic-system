import { bilingual } from "@utils/lang-context";

/** Display titles per punishment type, reused across proof, approval, and notice embeds. */
export const PUNISH_TITLES = bilingual({
    warn: "<:warning:1578749104303902810> Warning",
    mute: "🔇 Mute",
    ban: "<:block:1578748683791503390> Ban",
}, {
    warn: "<:warning:1578749104303902810> تحذير",
    mute: "🔇 ميوت",
    ban: "<:block:1578748683791503390> باند",
});

/** Text for the proof-of-evidence modal, DM prompt, and proof log embed. */
export const PUNISH_PROOF_MESSAGES = bilingual({
    modalTitle: (typeTitle: string) => `${typeTitle}: proof required`,
    noteLabel: "Proof note",
    noteDescription: "Optional context for the evidence you're attaching",
    fileLabel: "Proof image",
    fileDescription: "Attach a screenshot showing the reason for this action",

    submittedTitle: (typeTitle: string) => `${typeTitle}: proof submitted`,
    targetFieldName: "Target",
    moderatorFieldName: "Moderator",
    noteFieldName: "Note",

    dmDescription: (type: string, targetId: string) =>
        `You used the \`${type}\` shortcut on <@${targetId}>. Attach proof below before this action is finalized.`,
    dmButtonLabel: "Submit proof",
    dmButtonEmoji: "<:attachment:1578748510055039006>",
}, {
    modalTitle: (typeTitle: string) => `${typeTitle}: الدليل مطلوب`,
    noteLabel: "ملاحظة الدليل",
    noteDescription: "شرح اختياري للدليل اللي ترفقه",
    fileLabel: "صورة الدليل",
    fileDescription: "أرفق صورة توضح سبب العقوبة",

    submittedTitle: (typeTitle: string) => `${typeTitle}: تم إرسال الدليل`,
    targetFieldName: "العضو",
    moderatorFieldName: "المشرف",
    noteFieldName: "ملاحظة",

    dmDescription: (type: string, targetId: string) =>
        `استخدمت اختصار \`${type}\` على <@${targetId}>. أرفق الدليل تحت قبل اعتماد العقوبة.`,
    dmButtonLabel: "إرسال الدليل",
    dmButtonEmoji: "<:attachment:1578748510055039006>",
});

/** Text for the senior-approval request posted to the punishments case channel. */
export const PUNISH_APPROVAL_MESSAGES = bilingual({
    title: (typeTitle: string) => `${typeTitle}: approval required`,
    targetFieldName: "Target",
    requestedByFieldName: "Requested by",
    reasonFieldName: "Reason",
    durationFieldName: "Duration",
    durationValue: (hours: string) => `${hours} hour(s)`,
    typeFieldName: "Type",
    permanentBanValue: "Permanent ban",
    tempBanValue: (days: string) => `Temporary ban (${days} day(s))`,
    approveLabel: "Approve",
    approveEmoji: "<:success:1578749069147504650>",
    denyLabel: "Deny",
    denyEmoji: "<:close:1578748691442049164>",
}, {
    title: (typeTitle: string) => `${typeTitle}: تحتاج موافقة`,
    targetFieldName: "العضو",
    requestedByFieldName: "طلب من",
    reasonFieldName: "السبب",
    durationFieldName: "المدة",
    durationValue: (hours: string) => `${hours} ساعة`,
    typeFieldName: "النوع",
    permanentBanValue: "باند دائم",
    tempBanValue: (days: string) => `باند مؤقت (${days} يوم)`,
    approveLabel: "موافقة",
    approveEmoji: "<:success:1578749069147504650>",
    denyLabel: "رفض",
    denyEmoji: "<:close:1578748691442049164>",
});
