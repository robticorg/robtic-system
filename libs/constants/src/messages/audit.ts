import { bilingual } from "@utils/lang-context";

/** Titles and field labels for the moderation audit embeds. */
export const AUDIT_MESSAGES = bilingual({
    memberJoinTitle: "<:document:1578748701407584460> Member joined",
    memberLeaveTitle: "<:document:1578748701407584460> Member left",
    memberKickTitle: "<:document:1578748701407584460> Member kicked",
    memberBanTitle: "<:document:1578748701407584460> Member banned",
    messageDeleteTitle: "<:document:1578748701407584460> Message deleted",
    channelCreateTitle: "<:document:1578748701407584460> Channel created",
    channelDeleteTitle: "<:document:1578748701407584460> Channel deleted",
    roleUpdateTitle: "<:document:1578748701407584460> Member roles changed",

    userFieldName: "User",
    targetFieldName: "Target",
    executorFieldName: "By",
    reasonFieldName: "Reason",
    accountCreatedFieldName: "Account created",
    authorFieldName: "Author",
    channelFieldName: "Channel",
    messageIdFieldName: "Message ID",
    contentFieldName: "Content",
    typeFieldName: "Type",
    addedRolesFieldName: "Roles added",
    removedRolesFieldName: "Roles removed",

    unknownValue: "Unknown",
    noneValue: "none",
    noReasonProvided: "No reason given",
    emptyOrUncached: "(empty or not cached)",
}, {
    memberJoinTitle: "<:document:1578748701407584460> دخول عضو",
    memberLeaveTitle: "<:document:1578748701407584460> خروج عضو",
    memberKickTitle: "<:document:1578748701407584460> طرد عضو",
    memberBanTitle: "<:document:1578748701407584460> تبنيد عضو",
    messageDeleteTitle: "<:document:1578748701407584460> حذف رسالة",
    channelCreateTitle: "<:document:1578748701407584460> إنشاء روم",
    channelDeleteTitle: "<:document:1578748701407584460> حذف روم",
    roleUpdateTitle: "<:document:1578748701407584460> تغيير رتب عضو",

    userFieldName: "العضو",
    targetFieldName: "المستهدف",
    executorFieldName: "بواسطة",
    reasonFieldName: "السبب",
    accountCreatedFieldName: "إنشاء الحساب",
    authorFieldName: "الكاتب",
    channelFieldName: "الروم",
    messageIdFieldName: "آيدي الرسالة",
    contentFieldName: "المحتوى",
    typeFieldName: "النوع",
    addedRolesFieldName: "رتب مضافة",
    removedRolesFieldName: "رتب مسحوبة",

    unknownValue: "غير معروف",
    noneValue: "لا يوجد",
    noReasonProvided: "بدون سبب",
    emptyOrUncached: "(فارغة أو غير محفوظة)",
});

/** Human-readable names for Discord channel type ids used in audit embeds. */
export const CHANNEL_TYPE_LABELS: Record<number, string> = bilingual<Record<number, string>>({
    0: "Text channel",
    2: "Voice channel",
    4: "Category",
    5: "Announcement channel",
    13: "Stage channel",
    15: "Forum channel",
}, {
    0: "روم كتابي",
    2: "روم صوتي",
    4: "كاتيقوري",
    5: "روم إعلانات",
    13: "روم ستيج",
    15: "روم منتدى",
});
