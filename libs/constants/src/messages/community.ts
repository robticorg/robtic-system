import { bilingual } from "@utils/lang-context";

/** Embed titles/descriptions for the community bot's activity, support, and decay logs. */
export const COMMUNITY_MESSAGES = bilingual({
    levelUpTitle: "<:upload:1578749082254446652> Level up!",
    xpGainedTitle: "<:new:1578748885981995090> XP gained",
    levelUpDescription: (username: string, level: number) => `**${username}** reached level **${level}**!`,

    supportPointsTitle: "🎫 Support points",
    supportPenaltyTitle: "🎫 Support penalty",

    sessionTitles: {
        created: "<:message:1578748878294089808> Support session opened",
        claimed: "🤚 Support session claimed",
        resolved: "<:success:1578749069147504650> Support session resolved",
        "auto-closed": "⏰ Support session closed automatically",
        reassigned: "<:replay:1578748909465903195> Support session reassigned",
    } as Record<string, string>,

    aiDecisionTitle: (fallback: boolean) => `🤖 AI decision${fallback ? " (fallback)" : ""}`,

    levelDownDecayTitle: "📉 Level down (inactivity)",
    xpDecayTitle: "📉 XP lost (inactivity)",

    staffPenaltyTitle: "<:warning:1578749104303902810> Staff support penalty",

    staffReminderTitle: "<:bookmark:1578748685485998160> Support channel reminder",
    staffReminderDescription:
        "Hey! You and another staff member have been chatting in a **support channel**.\n\n" +
        "Please keep support channels for helping members. Use staff channels for talk between staff.",

    claimWarningTitle: "<:warning:1578749104303902810> Session already claimed",
    claimWarningDescription: (channelId: string) =>
        `Another staff member already claimed the support session in <#${channelId}>.\n\n` +
        "Please don't step into claimed sessions. If the assigned staff member doesn't answer for **10 minutes**, the session is reassigned automatically.",

    claimTakeoverTitle: "<:replay:1578748909465903195> Session reassigned to you",
    claimTakeoverDescription: (channelId: string, originalStaffId: string) =>
        `The previous staff member (<@${originalStaffId}>) didn't answer for over **10 minutes** in <#${channelId}>.\n\n` +
        "The session is yours now. Please help the member.",

    penaltyReasons: {
        ignoredUser: "Ignored the member for 10+ minutes, session reassigned",
        intruding: (claimedBy: string) => `Stepped into a session claimed by <@${claimedBy}>`,
        staffChatAfterWarning: "Kept chatting with staff after a warning",
    },

    resolutionReasons: {
        aiConversationEndStaff: "AI detected the conversation ended (staff)",
        memberEnded: "The member ended the conversation",
        takeoverDetails: (previousStaff: string) => `Previous staff: <@${previousStaff}> (inactive over 10 min, -1 point)`,
    },
}, {
    levelUpTitle: "<:upload:1578749082254446652> ترقية مستوى!",
    xpGainedTitle: "<:new:1578748885981995090> خبرة جديدة",
    levelUpDescription: (username: string, level: number) => `**${username}** وصل للمستوى **${level}**!`,

    supportPointsTitle: "🎫 نقاط الدعم",
    supportPenaltyTitle: "🎫 خصم دعم",

    sessionTitles: {
        created: "<:message:1578748878294089808> فتح جلسة دعم",
        claimed: "🤚 استلام جلسة دعم",
        resolved: "<:success:1578749069147504650> حل جلسة دعم",
        "auto-closed": "⏰ إغلاق جلسة دعم تلقائياً",
        reassigned: "<:replay:1578748909465903195> تحويل جلسة دعم",
    } as Record<string, string>,

    aiDecisionTitle: (fallback: boolean) => `🤖 قرار الذكاء الاصطناعي${fallback ? " (احتياطي)" : ""}`,

    levelDownDecayTitle: "📉 نزول مستوى (عدم نشاط)",
    xpDecayTitle: "📉 خسارة خبرة (عدم نشاط)",

    staffPenaltyTitle: "<:warning:1578749104303902810> خصم على الإداري",

    staffReminderTitle: "<:bookmark:1578748685485998160> تذكير روم الدعم",
    staffReminderDescription:
        "هلا! أنت وإداري ثاني تسولفون في **روم دعم**.\n\n" +
        "خلوا رومات الدعم لمساعدة الأعضاء، واستخدموا رومات الإدارة للسوالف بينكم.",

    claimWarningTitle: "<:warning:1578749104303902810> الجلسة مستلمة",
    claimWarningDescription: (channelId: string) =>
        `إداري ثاني استلم جلسة الدعم في <#${channelId}>.\n\n` +
        "لا تتدخل في الجلسات المستلمة. إذا ما رد الإداري المسؤول خلال **10 دقائق**، الجلسة تتحول تلقائياً.",

    claimTakeoverTitle: "<:replay:1578748909465903195> تحولت لك الجلسة",
    claimTakeoverDescription: (channelId: string, originalStaffId: string) =>
        `الإداري السابق (<@${originalStaffId}>) ما رد أكثر من **10 دقائق** في <#${channelId}>.\n\n` +
        "الجلسة صارت لك. ساعد العضو.",

    penaltyReasons: {
        ignoredUser: "تجاهل العضو أكثر من 10 دقائق وتحولت الجلسة",
        intruding: (claimedBy: string) => `تدخل في جلسة استلمها <@${claimedBy}>`,
        staffChatAfterWarning: "استمر يسولف مع الإدارة بعد التنبيه",
    },

    resolutionReasons: {
        aiConversationEndStaff: "الذكاء الاصطناعي اكتشف نهاية المحادثة (إداري)",
        memberEnded: "العضو أنهى المحادثة",
        takeoverDetails: (previousStaff: string) => `الإداري السابق: <@${previousStaff}> (غير نشط أكثر من 10 دقائق، -1 نقطة)`,
    },
});
