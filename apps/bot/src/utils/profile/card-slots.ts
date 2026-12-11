// The four /profile cards' slots, from Canvas/profile-card-slots.json (the designer's file): where each value goes on
// images/profile/<card>.png, in the template's own pixels (1280×720). x/y is the top-left of the box.

export interface Slot {
    x: number;
    y: number;
    w: number;
    h: number;
    fontSize?: number;
    fontWeight?: number;
    color?: string;
    align?: string;
    chipHeight?: number;
    fill?: string;
    radius?: number;
    shape?: string;
    icon?: string;
    note?: string;
}

export const PROFILE_SLOTS = {
    "profile-public": {
        "displayName": {
            "x": 224,
            "y": 198,
            "w": 822,
            "h": 44,
            "fontSize": 38,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "username": {
            "x": 224,
            "y": 253,
            "w": 94,
            "h": 20,
            "fontSize": 16,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "badge.streak": {
            "x": 328,
            "y": 250,
            "w": 130,
            "h": 26,
            "fontSize": 13,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "badge.topCombo": {
            "x": 467,
            "y": 250,
            "w": 112,
            "h": 26,
            "fontSize": 13,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "badge.topStreak": {
            "x": 589,
            "y": 250,
            "w": 107,
            "h": 26,
            "fontSize": 13,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "bio": {
            "x": 224,
            "y": 286,
            "w": 640,
            "h": 22,
            "fontSize": 15,
            "fontWeight": 400,
            "color": "rgb(196, 198, 204)",
            "align": "start"
        },
        "accountCreated": {
            "x": 1102,
            "y": 223,
            "w": 130,
            "h": 19,
            "fontSize": 15,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "joinedServer": {
            "x": 1102,
            "y": 271,
            "w": 104,
            "h": 19,
            "fontSize": 15,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "messageLevel": {
            "x": 561,
            "y": 357,
            "w": 49,
            "h": 20,
            "fontSize": 17,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "voiceLevel": {
            "x": 1165,
            "y": 357,
            "w": 44,
            "h": 20,
            "fontSize": 17,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "messageXp": {
            "x": 149,
            "y": 407,
            "w": 110,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "voiceXp": {
            "x": 748,
            "y": 407,
            "w": 98,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "voiceXpEarned": {
            "x": 1037,
            "y": 407,
            "w": 172,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "totalXp": {
            "x": 103,
            "y": 534,
            "w": 79,
            "h": 28,
            "fontSize": 22,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "rank": {
            "x": 300,
            "y": 534,
            "w": 33,
            "h": 28,
            "fontSize": 22,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "streak": {
            "x": 497,
            "y": 534,
            "w": 65,
            "h": 28,
            "fontSize": 22,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "streakBest": {
            "x": 497,
            "y": 566,
            "w": 65,
            "h": 16,
            "fontSize": 13,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "combo": {
            "x": 694,
            "y": 534,
            "w": 104,
            "h": 28,
            "fontSize": 22,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "comboSub": {
            "x": 694,
            "y": 566,
            "w": 104,
            "h": 16,
            "fontSize": 13,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "points": {
            "x": 892,
            "y": 534,
            "w": 65,
            "h": 28,
            "fontSize": 22,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "pointsRank": {
            "x": 892,
            "y": 566,
            "w": 65,
            "h": 16,
            "fontSize": 13,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "voiceTime": {
            "x": 1089,
            "y": 534,
            "w": 106,
            "h": 28,
            "fontSize": 22,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "voiceWeek": {
            "x": 1089,
            "y": 566,
            "w": 106,
            "h": 16,
            "fontSize": 13,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "roles": {
            "x": 160,
            "y": 655,
            "w": 1050,
            "h": 24,
            "chipHeight": 24,
            "fontSize": 13,
            "note": "area for role chips"
        },
        "banner": {
            "x": 0,
            "y": 0,
            "w": 1280,
            "h": 180
        },
        "avatar": {
            "x": 57,
            "y": 125,
            "w": 130,
            "h": 130
        },
        "accentBar": {
            "x": 0,
            "y": 180,
            "w": 1280,
            "h": 4,
            "fill": "profileColor"
        },
        "avatarRing": {
            "x": 48,
            "y": 116,
            "w": 148,
            "h": 148,
            "fill": "profileColor",
            "shape": "circle"
        },
        "messageBar": {
            "x": 149,
            "y": 387,
            "w": 461,
            "h": 10,
            "fill": "profileColor",
            "radius": 5,
            "note": "draw fill width = track w * progress"
        },
        "voiceBar": {
            "x": 748,
            "y": 387,
            "w": 461,
            "h": 10,
            "fill": "profileColor",
            "radius": 5,
            "note": "draw fill width = track w * progress"
        }
    },
    "profile-private": {
        "displayName": {
            "x": 224,
            "y": 198,
            "w": 117,
            "h": 44,
            "fontSize": 38,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "username": {
            "x": 224,
            "y": 253,
            "w": 94,
            "h": 20,
            "fontSize": 16,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "badge.streak": {
            "x": 328,
            "y": 250,
            "w": 130,
            "h": 26,
            "fontSize": 13,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "badge.topCombo": {
            "x": 467,
            "y": 250,
            "w": 112,
            "h": 26,
            "fontSize": 13,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "badge.topStreak": {
            "x": 589,
            "y": 250,
            "w": 107,
            "h": 26,
            "fontSize": 13,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "bio": {
            "x": 224,
            "y": 286,
            "w": 640,
            "h": 22,
            "fontSize": 15,
            "fontWeight": 400,
            "color": "rgb(196, 198, 204)",
            "align": "start"
        },
        "accountCreated": {
            "x": 1102,
            "y": 223,
            "w": 130,
            "h": 19,
            "fontSize": 15,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "joinedServer": {
            "x": 1102,
            "y": 271,
            "w": 104,
            "h": 19,
            "fontSize": 15,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "messageLevel": {
            "x": 561,
            "y": 355,
            "w": 49,
            "h": 20,
            "fontSize": 17,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "voiceLevel": {
            "x": 1165,
            "y": 355,
            "w": 44,
            "h": 20,
            "fontSize": 17,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "messageXp": {
            "x": 149,
            "y": 405,
            "w": 110,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "voiceXp": {
            "x": 748,
            "y": 405,
            "w": 98,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "voiceXpEarned": {
            "x": 1037,
            "y": 405,
            "w": 172,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "banner": {
            "x": 0,
            "y": 0,
            "w": 1280,
            "h": 180
        },
        "avatar": {
            "x": 57,
            "y": 125,
            "w": 130,
            "h": 130
        },
        "accentBar": {
            "x": 0,
            "y": 180,
            "w": 1280,
            "h": 4,
            "fill": "profileColor"
        },
        "avatarRing": {
            "x": 48,
            "y": 116,
            "w": 148,
            "h": 148,
            "fill": "profileColor",
            "shape": "circle"
        },
        "messageBar": {
            "x": 149,
            "y": 385,
            "w": 461,
            "h": 10,
            "fill": "profileColor",
            "radius": 5,
            "note": "draw fill width = track w * progress"
        },
        "voiceBar": {
            "x": 748,
            "y": 385,
            "w": 461,
            "h": 10,
            "fill": "profileColor",
            "radius": 5,
            "note": "draw fill width = track w * progress"
        },
        "privateLock": {
            "x": 353,
            "y": 205,
            "w": 30,
            "h": 30,
            "icon": "lock.png",
            "note": "draw right after the display name, 12px gap"
        }
    },
    "profile-staff": {
        "displayName": {
            "x": 144,
            "y": 50,
            "w": 959,
            "h": 34,
            "fontSize": 28,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "username": {
            "x": 144,
            "y": 87,
            "w": 959,
            "h": 19,
            "fontSize": 15,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "avatar": {
            "x": 55,
            "y": 47,
            "w": 62,
            "h": 62
        },
        "roles": {
            "x": 72,
            "y": 202,
            "w": 536,
            "h": 136,
            "chipHeight": 28,
            "fontSize": 13,
            "note": "area for role chips"
        },
        "punishmentLevel": {
            "x": 672,
            "y": 206,
            "w": 72,
            "h": 56,
            "fontSize": 56,
            "fontWeight": 700,
            "color": "rgb(233, 196, 106)",
            "align": "start"
        },
        "punishmentName": {
            "x": 1139,
            "y": 237,
            "w": 69,
            "h": 24,
            "fontSize": 13,
            "fontWeight": 600,
            "color": "rgb(233, 196, 106)",
            "align": "start"
        },
        "activePunishments": {
            "x": 688,
            "y": 582,
            "w": 139,
            "h": 36,
            "fontSize": 30,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "totalRecords": {
            "x": 871,
            "y": 582,
            "w": 139,
            "h": 36,
            "fontSize": 30,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "notesCount": {
            "x": 1053,
            "y": 582,
            "w": 139,
            "h": 36,
            "fontSize": 30,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "accentBar": {
            "x": 0,
            "y": 0,
            "w": 1280,
            "h": 4,
            "fill": "profileColor"
        },
        "avatarRing": {
            "x": 48,
            "y": 40,
            "w": 76,
            "h": 76,
            "fill": "profileColor",
            "shape": "circle"
        },
        "punishmentScale": {
            "x": 672,
            "y": 308,
            "w": 536,
            "h": 10,
            "note": "marker x = x + w * level/100"
        },
        "punishmentMarker": {
            "x": 852,
            "y": 302,
            "w": 4,
            "h": 22,
            "fill": "#EDEEF0"
        }
    },
    "profile-history": {
        "displayName": {
            "x": 144,
            "y": 50,
            "w": 959,
            "h": 34,
            "fontSize": 28,
            "fontWeight": 700,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "subtitle": {
            "x": 144,
            "y": 87,
            "w": 959,
            "h": 19,
            "fontSize": 15,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "avatar": {
            "x": 55,
            "y": 47,
            "w": 62,
            "h": 62
        },
        "recordsCount": {
            "x": 600,
            "y": 166,
            "w": 115,
            "h": 16,
            "fontSize": 13,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "notesCount": {
            "x": 1162,
            "y": 166,
            "w": 46,
            "h": 16,
            "fontSize": 13,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record1.type": {
            "x": 72,
            "y": 214,
            "w": 74,
            "h": 23,
            "fontSize": 12,
            "fontWeight": 600,
            "color": "rgb(240, 138, 75)",
            "align": "center"
        },
        "record1.reason": {
            "x": 160,
            "y": 208,
            "w": 487,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "record1.meta": {
            "x": 160,
            "y": 228,
            "w": 487,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record1.status": {
            "x": 661,
            "y": 215,
            "w": 54,
            "h": 21,
            "fontSize": 12,
            "fontWeight": 500,
            "color": "rgb(242, 119, 123)",
            "align": "start"
        },
        "record2.type": {
            "x": 72,
            "y": 280,
            "w": 74,
            "h": 23,
            "fontSize": 12,
            "fontWeight": 600,
            "color": "rgb(233, 196, 106)",
            "align": "center"
        },
        "record2.reason": {
            "x": 160,
            "y": 274,
            "w": 480,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "record2.meta": {
            "x": 160,
            "y": 294,
            "w": 480,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record2.status": {
            "x": 654,
            "y": 281,
            "w": 61,
            "h": 21,
            "fontSize": 12,
            "fontWeight": 500,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record3.type": {
            "x": 72,
            "y": 346,
            "w": 74,
            "h": 23,
            "fontSize": 12,
            "fontWeight": 600,
            "color": "rgb(240, 138, 75)",
            "align": "center"
        },
        "record3.reason": {
            "x": 160,
            "y": 340,
            "w": 480,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "record3.meta": {
            "x": 160,
            "y": 360,
            "w": 480,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record3.status": {
            "x": 654,
            "y": 347,
            "w": 61,
            "h": 21,
            "fontSize": 12,
            "fontWeight": 500,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record4.type": {
            "x": 72,
            "y": 412,
            "w": 74,
            "h": 23,
            "fontSize": 12,
            "fontWeight": 600,
            "color": "rgb(233, 196, 106)",
            "align": "center"
        },
        "record4.reason": {
            "x": 160,
            "y": 406,
            "w": 480,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "record4.meta": {
            "x": 160,
            "y": 426,
            "w": 480,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record4.status": {
            "x": 654,
            "y": 413,
            "w": 61,
            "h": 21,
            "fontSize": 12,
            "fontWeight": 500,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record5.type": {
            "x": 72,
            "y": 478,
            "w": 74,
            "h": 23,
            "fontSize": 12,
            "fontWeight": 600,
            "color": "rgb(233, 196, 106)",
            "align": "center"
        },
        "record5.reason": {
            "x": 160,
            "y": 472,
            "w": 470,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "record5.meta": {
            "x": 160,
            "y": 492,
            "w": 470,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record5.status": {
            "x": 644,
            "y": 479,
            "w": 71,
            "h": 21,
            "fontSize": 12,
            "fontWeight": 500,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record6.type": {
            "x": 72,
            "y": 544,
            "w": 74,
            "h": 23,
            "fontSize": 12,
            "fontWeight": 600,
            "color": "rgb(242, 119, 123)",
            "align": "center"
        },
        "record6.reason": {
            "x": 160,
            "y": 538,
            "w": 480,
            "h": 17,
            "fontSize": 14,
            "fontWeight": 500,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "record6.meta": {
            "x": 160,
            "y": 558,
            "w": 480,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "record6.status": {
            "x": 654,
            "y": 545,
            "w": 61,
            "h": 21,
            "fontSize": 12,
            "fontWeight": 500,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "note1.box": {
            "x": 779,
            "y": 196,
            "w": 429,
            "h": 92,
            "fontSize": 16,
            "fontWeight": 400,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "note1.text": {
            "x": 795,
            "y": 210,
            "w": 397,
            "h": 41,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(220, 221, 225)",
            "align": "start"
        },
        "note1.meta": {
            "x": 795,
            "y": 259,
            "w": 397,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "note2.box": {
            "x": 779,
            "y": 300,
            "w": 429,
            "h": 92,
            "fontSize": 16,
            "fontWeight": 400,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "note2.text": {
            "x": 795,
            "y": 314,
            "w": 397,
            "h": 41,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(220, 221, 225)",
            "align": "start"
        },
        "note2.meta": {
            "x": 795,
            "y": 362,
            "w": 397,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "note3.box": {
            "x": 779,
            "y": 403,
            "w": 429,
            "h": 71,
            "fontSize": 16,
            "fontWeight": 400,
            "color": "rgb(237, 238, 240)",
            "align": "start"
        },
        "note3.text": {
            "x": 795,
            "y": 417,
            "w": 397,
            "h": 20,
            "fontSize": 14,
            "fontWeight": 400,
            "color": "rgb(220, 221, 225)",
            "align": "start"
        },
        "note3.meta": {
            "x": 795,
            "y": 445,
            "w": 397,
            "h": 15,
            "fontSize": 12,
            "fontWeight": 400,
            "color": "rgb(154, 157, 166)",
            "align": "start"
        },
        "accentBar": {
            "x": 0,
            "y": 0,
            "w": 1280,
            "h": 4,
            "fill": "profileColor"
        },
        "avatarRing": {
            "x": 48,
            "y": 40,
            "w": 76,
            "h": 76,
            "fill": "profileColor",
            "shape": "circle"
        }
    }
} as const satisfies Record<string, Record<string, Slot>>;
