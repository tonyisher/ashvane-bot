// Ticket types. `access`: role keys that can view/reply. `alert`: role key pinged on open.
export const TICKET_TYPES = {
    support: {
        label: "General Support",
        emoji: "🛟",
        description: "Questions, help with roles, anything else",
        access: ["helper", "moderator", "admin", "developer", "manager"],
        alert: "alert:support",
        questions: [
            { id: "topic", label: "What do you need help with?", style: "short", max: 100 },
            { id: "details", label: "Explain in detail", style: "paragraph", max: 1000 },
        ],
    },
    report: {
        label: "Report a Player",
        emoji: "🚩",
        description: "Cheating, rule breaking, harassment",
        access: ["moderator", "admin", "developer", "manager"],
        alert: "alert:report",
        questions: [
            { id: "who", label: "Who are you reporting? (IGN / Discord)", style: "short", max: 100 },
            { id: "what", label: "What did they do?", style: "paragraph", max: 1000 },
            {
                id: "evidence",
                label: "Evidence (links to clips or screenshots)",
                style: "paragraph",
                max: 1000,
                required: false,
            },
        ],
    },
    tiertest: {
        label: "Tier Test",
        emoji: "⚔️",
        description: "Get tested and earn your tier",
        access: ["tiertester", "admin", "developer", "manager"],
        alert: "alert:tiertest",
        modeAccess: true,
        questions: [
            { id: "ign", label: "Your in-game name (IGN)", style: "short", max: 32 },
            { id: "region", label: "Region (EU / NA / AS)", style: "short", max: 10 },
            { id: "timezone", label: "Your timezone (e.g. GMT+2)", style: "short", max: 30 },
            { id: "availability", label: "When are you free to test?", style: "paragraph", max: 300 },
        ],
    },
    admin: {
        label: "Admin Ticket",
        emoji: "🛡️",
        description: "Something only an admin can handle",
        access: ["admin", "developer", "manager"],
        alert: "alert:admin",
        questions: [
            { id: "topic", label: "What is this about?", style: "short", max: 100 },
            { id: "details", label: "Explain in detail", style: "paragraph", max: 1000 },
        ],
    },
    partnership: {
        label: "Partnership",
        emoji: "🤝",
        description: "Partner your server with us (30+ members)",
        access: ["partnermgr", "admin", "developer", "manager"],
        alert: "partnermgr",
        questions: [],
    },
};

export const STAFF_FULL = ["admin", "developer", "manager"]; // can force-claim
export const INACTIVITY_WARN_H = 24;
export const INACTIVITY_CLOSE_H = 24; // after the warning
export const CLOSE_REQUEST_DEFAULT_H = 12;
export const TRANSCRIPT_DAYS = 90;
export const PARTNER_MIN_MEMBERS = 30;
