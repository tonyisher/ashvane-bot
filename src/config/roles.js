// Target role layout for the server, highest first. (Default community: Capitano's Network)
// `from` = existing role IDs to rename/reuse (first one is kept; the rest get their members moved then deleted).
// icon: a file in assets/role-icons (logo-based staff icons) or emoji: a unicode emoji (Twemoji, rendered by Discord).
// colors: [primary, secondary] gradient (needs boost level 2+); color: single colour.
import { PermissionFlagsBits as P } from "discord.js";

const SLOW = P.BypassSlowmode ?? 0n;
const STAFF_BASE = P.ViewAuditLog | P.ManageMessages | P.ManageThreads | P.ModerateMembers | SLOW;

export const GAME_MODES = ["SkyWars", "Midfight", "BedFight", "BUHC", "Nodebuff", "SG"]; // the modes Capitano tests
export const TESTER_NAMES = {
    SkyWars: "SW Tier Tester",
    Midfight: "MIDF Tier Tester",
    BedFight: "BEDF Tier Tester",
    BUHC: "BUHC Tier Tester",
    Nodebuff: "NODE Tier Tester",
    SG: "SG Tier Tester",
};

// Tier ladder, best first (mobile standard): High / Mid / Low for each letter. Role name: "High S Tier (Sword)".
export const LETTERS = ["S", "A", "B", "C", "D"];
export const LEVELS = ["High", "Mid", "Low"];
export const TIERS = LETTERS.flatMap((l) => LEVELS.map((v) => `${v} ${l}`)); // 'High S' … 'Low D'
export const tierRoleName = (tier, mode) => `${tier} Tier (${mode})`;
const TIER_COLORS = {
    // Capitano's picks
    S: ["#8B5A2B", "#C8955F"], // brown
    A: ["#22C55E", "#86EFAC"], // green
    B: ["#7DD3FC", "#BAE6FD"], // light blue
    C: ["#1E4FBF", "#4F7BE0"], // blue, a little dark
    D: ["#F2DC7A", "#FFF1B8"], // soft yellow
};

const TESTER_FROM = {
    SkyWars: ["1574041977010258052"],
    Midfight: ["1574041931133091860"],
    BUHC: ["1574041873461411911"],
    BedFight: ["1574042079057682502"],
    SG: ["1574042018609373184"],
    Nodebuff: ["1575253163924004904"],
};

export const ROLES = [
    { key: "asterisk", name: "*", colors: ["#FFFFFF", "#B8C6FF"], icon: "asterisk.png", perms: 0n, aboveBot: true },
    // (bot's own managed role sits here; bots can't edit their own role, so this one carries the icon and list grouping)
    {
        key: "firstmate",
        name: process.env.BOT_NAME || "Ashvane",
        colors: ["#FFFFFF", "#22E4FF"],
        icon: "first-mate.png",
        hoist: true,
        perms: 0n,
    },
    // Capitano's own role, in the server logo's neon cyan → purple
    {
        key: "owner",
        name: "Owner",
        from: ["1573682638303133746"],
        colors: ["#22E4FF", "#B026FF"],
        icon: "owner.png",
        hoist: true,
        perms: P.Administrator,
    },
    {
        key: "coowner",
        name: "Co-Owner",
        from: ["1574571677168177192"],
        colors: ["#FF8A00", "#FFE7A3"],
        icon: "co-owner.png",
        hoist: true,
        perms: P.Administrator,
    },
    {
        key: "manager",
        name: "Manager",
        from: ["1574041110832087120"],
        colors: ["#FF3CAC", "#FF9A5A"],
        icon: "manager.png",
        hoist: true,
        perms:
            STAFF_BASE |
            P.ManageGuild |
            P.ManageRoles |
            P.ManageChannels |
            P.ManageWebhooks |
            P.ManageNicknames |
            P.ManageGuildExpressions |
            P.ManageEvents |
            P.BanMembers |
            P.KickMembers |
            P.MentionEveryone |
            P.MoveMembers |
            P.MuteMembers |
            P.DeafenMembers |
            P.ViewGuildInsights |
            P.PrioritySpeaker,
    },
    {
        key: "developer",
        name: "Developer",
        from: ["1574462162749886464"],
        colors: ["#1FD86B", "#C4FFD8"],
        icon: "developer.png",
        hoist: true,
        perms:
            STAFF_BASE |
            P.ManageChannels |
            P.ManageWebhooks |
            P.ManageGuildExpressions |
            P.ManageNicknames |
            P.KickMembers |
            P.BanMembers |
            P.MentionEveryone |
            P.MoveMembers |
            P.ViewGuildInsights,
    },
    {
        key: "admin",
        name: "Admin",
        from: ["1574254140060598342"],
        colors: ["#E8344E", "#FF8FA3"],
        icon: "admin.png",
        hoist: true,
        perms:
            STAFF_BASE |
            P.ManageRoles |
            P.ManageChannels |
            P.ManageNicknames |
            P.ManageEvents |
            P.BanMembers |
            P.KickMembers |
            P.MentionEveryone |
            P.MoveMembers |
            P.MuteMembers |
            P.DeafenMembers,
    },
    {
        key: "moderator",
        name: "Moderator",
        from: ["1574252580585087068"],
        colors: ["#2563FF", "#4FD8FF"],
        icon: "moderator.png",
        hoist: true,
        perms: STAFF_BASE | P.ManageNicknames | P.KickMembers | P.MoveMembers | P.MuteMembers | P.DeafenMembers,
    },
    {
        key: "helper",
        name: "Helper",
        colors: ["#5CC8FF", "#D8F6FF"],
        icon: "helper.png",
        hoist: true,
        perms: P.ManageMessages | P.ModerateMembers | SLOW,
    },
    {
        key: "tiertester",
        name: "Senior Tier Tester",
        from: ["1574255544787800215"],
        colors: ["#FF2D95", "#FFB3DA"],
        icon: "tier-tester.png",
        hoist: true,
        perms: SLOW,
    },
    {
        key: "partnermgr",
        name: "Partnership Manager",
        colors: ["#10B981", "#6EE7B7"],
        icon: "partnership-manager.png",
        perms: 0n,
        mentionable: false,
    },
    // ticket alert roles (staff pick these in the staff alerts panel)
    { key: "alert:support", name: "Support Alerts", color: "#60A5FA", emoji: "🛟", perms: 0n },
    { key: "alert:report", name: "Report Alerts", color: "#F87171", emoji: "🚩", perms: 0n },
    { key: "alert:tiertest", name: "Tier Test Alerts", color: "#F472B6", emoji: "⚔️", perms: 0n },
    { key: "alert:admin", name: "Admin Ticket Alerts", color: "#FB923C", emoji: "🛡️", perms: 0n },
    { key: "alert:apps", name: "Application Alerts", color: "#A78BFA", emoji: "📝", perms: 0n },
    { key: "staff", name: "Staff", from: ["1574253590858436608"], color: "#7C8CFF", perms: 0n, mentionable: true }, // ping role, owners excluded
    { key: "bypass", name: "Bypass", color: "#FFFFFF", perms: 0n },
    { key: "quarantined", name: "Quarantined", color: "#5A5A66", emoji: "🔒", perms: 0n },
    {
        key: "veteran",
        name: "Retired Staff",
        from: ["1574459947180097578"],
        colors: ["#C9A227", "#FFF1B8"],
        icon: "veteran.png",
        hoist: true,
        perms: 0n,
    },
    { key: "partner", name: "Partner", colors: ["#22C55E", "#A7F3D0"], icon: "partner.png", hoist: true, perms: 0n },
    {
        key: "creator",
        name: "Famous",
        from: ["1574461384006172795", "1574461621051330670"],
        colors: ["#FF2E2E", "#FF9B9B"],
        icon: "content-creator.png",
        hoist: true,
        perms: 0n,
    },
    {
        key: "booster",
        name: "Server Booster",
        managedBooster: true,
        colors: ["#00E0C6", "#8AFFF0"],
        icon: "server-booster.png",
        hoist: true,
    },
    { key: "taguser", name: "Tag User", colors: ["#F59E0B", "#FDE68A"], emoji: "🏷️", perms: 0n },
    {
        key: "vip",
        name: "VIP",
        from: ["1574263092957945997"],
        colors: ["#FF5BF1", "#FFC2FA"],
        icon: "vip.png",
        hoist: true,
        perms: 0n,
    },
    { key: "level15", name: "Level 15", color: "#A3E635", emoji: "⭐", perms: 0n },
    { key: "level10", name: "Level 10", color: "#84CC16", perms: 0n },
    { key: "level5", name: "Level 5", color: "#65A30D", perms: 0n },
    // tester roles per mode
    ...GAME_MODES.map((m) => ({
        key: `tester:${m}`,
        name: TESTER_NAMES[m],
        from: TESTER_FROM[m],
        color: "#FF6FB5",
        perms: 0n,
    })),
    // tier roles per mode
    ...GAME_MODES.flatMap((m) =>
        TIERS.map((t) => ({
            key: `tier:${m}:${t}`,
            name: tierRoleName(t, m),
            colors: TIER_COLORS[t.split(" ")[1]],
            perms: 0n,
            onDemand: true,
        })),
    ),
    // device
    { key: "pc", name: "PC", from: ["1573714497586200607"], color: "#E0E0E0", perms: 0n },
    { key: "mobile", name: "Mobile", from: ["1574039045955125290"], color: "#E0E0E0", perms: 0n },
    { key: "otg", name: "otg", from: ["1574507224502640802"], color: "#E0E0E0", perms: 0n },
    { key: "controller", name: "Controller", from: ["1573714423355539526"], color: "#E0E0E0", perms: 0n },
    // regions
    { key: "eu", name: "Europe", from: ["1573714808778526980"], perms: 0n },
    { key: "na", name: "North America", from: ["1573714913535197258"], perms: 0n },
    { key: "as", name: "Asia", from: ["1573714868828241982"], perms: 0n },
    // pronouns
    { key: "hehim", name: "He/Him", from: ["1578544587285332100"], perms: 0n },
    { key: "sheher", name: "She/Her", from: ["1578544813513380033"], perms: 0n },
    { key: "theythem", name: "They/Them", perms: 0n },
    // pings
    {
        key: "p1v1",
        name: "1v1",
        from: ["1573714583632351422"],
        colors: ["#EF4444", "#FCA5A5"],
        emoji: "⚔️",
        perms: 0n,
        mentionable: true,
    },
    { key: "p2v2", name: "2v2", from: ["1574618251416174732"], perms: 0n, mentionable: true },
    { key: "pgiveaway", name: "Giveaways", from: ["1573714699395145809"], perms: 0n },
    { key: "ppolls", name: "Polls", from: ["1582136518233948272"], perms: 0n },
    { key: "ppack", name: "Pack ping", from: ["1574908377279242372"], perms: 0n },
    { key: "pthumb", name: "Thumbnails Ping", from: ["1575018900456996885"], perms: 0n },
    { key: "pannounce", name: "Announcement Ping", perms: 0n },
    { key: "thumbmaker", name: "Thumbnail Maker", from: ["1575020976192618496"], color: "#38BDF8", perms: 0n },
    {
        key: "member",
        name: "Member",
        from: ["1574617264341258450"],
        colors: ["#94A3B8", "#E2E8F0"],
        icon: "member.png",
        hoist: true,
        perms: 0n,
    },
    { key: "unverified", name: "Unverified", colors: ["#FF1F1F", "#FFFFFF"], perms: 0n },
    { key: "bots", name: "Bots", from: ["1574039281893244984"], color: "#5865F2", perms: 0n },
];

// Roles deleted outright (members lose them).
export const DELETE_ROLES = {
    "1573692887298744360": "gay",
    "1577409061383577620": "Braindead kid",
    "1576223538111713570": "Efficient",
    "1577389592531705988": "Risk for Capitano",
    "1577416013387927663": "Soap",
};

// Bots to remove (their managed roles disappear with them).
export const REMOVE_BOTS = {
    Carl: "Carl-bot",
    Arcane: "Arcane",
    VoiceMaster: "VoiceMaster",
    CountBot: "CountBot",
    TierForge: "TierForge",
};
export const KICK_USERS = { gole3m: "deleted account with Administrator" };

// @everyone baseline: no admin-ish perms, no invites (raid control), no mass mentions.
export const EVERYONE_PERMS =
    P.AddReactions |
    P.ViewChannel |
    P.SendMessages |
    P.EmbedLinks |
    P.AttachFiles |
    P.ReadMessageHistory |
    P.UseExternalEmojis |
    P.UseExternalStickers |
    P.Connect |
    P.Speak |
    P.Stream |
    P.UseVAD |
    P.ChangeNickname |
    P.UseApplicationCommands |
    P.RequestToSpeak |
    P.CreatePublicThreads |
    P.SendMessagesInThreads |
    P.UseEmbeddedActivities |
    P.UseSoundboard |
    P.UseExternalSounds |
    P.SendVoiceMessages |
    P.SendPolls |
    P.UseExternalApps;
