// Honeypot: a channel nobody should type in. Name rotates twice a day (120 names).
// Offences (kept forever): 1st = softban (kick + 24h of messages deleted), 2nd = 7-day ban, 3rd = permanent ban.
import { COMMUNITY_NAME, INVITE_URL } from "../config/brand.js";
import { COLORS } from "../lib/context.js";
import { getSetting, q, setSetting } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { securityOn } from "./security.js";

const PHRASES = [
    "do-not-type-here",
    "dont-chat-here",
    "no-messages-here",
    "do-not-talk-here",
    "stay-silent-here",
    "dont-send-anything",
    "no-typing-allowed",
    "keep-out-dont-type",
    "silence-only",
    "messages-are-banned",
    "dont-say-a-word",
    "not-a-chat-channel",
    "read-only-trap",
    "do-not-message",
    "zero-messages",
    "hands-off-keyboard",
    "no-chatting-at-all",
    "dont-even-try",
    "quiet-zone",
    "typing-gets-you-banned",
    "nothing-to-say-here",
    "do-not-post",
    "no-posting-allowed",
    "stop-dont-type",
    "leave-this-empty",
    "dont-reply-here",
    "mute-zone",
    "no-words-here",
    "dont-break-the-silence",
    "chat-elsewhere",
    "not-for-messages",
    "do-not-send",
    "no-texts-here",
    "keep-this-channel-empty",
    "dont-touch-this-chat",
    "forbidden-chat",
    "no-talking-zone",
    "dont-type-a-thing",
    "speak-and-get-banned",
    "trap-dont-type",
];
const EMOJIS = ["🚫", "⛔", "⚠️"];
export const HONEYPOT_NAMES = EMOJIS.flatMap((e) => PHRASES.map((p) => `╰・${e}・${p}`)); // 120 names

const HALF_DAY = 12 * 3600_000;
const currentName = () => HONEYPOT_NAMES[Math.floor(Date.now() / HALF_DAY) % HONEYPOT_NAMES.length];

async function rotate(ctx) {
    const ch = ctx.channel("honeypot");
    if (!ch) return;
    const name = currentName();
    if (ch.name !== name) await ch.setName(name, "Honeypot rotation").catch((e) => log.error("honeypot rename", e));
}

async function ensurePost(ctx) {
    const ch = ctx.channel("honeypot");
    if (!ch) return;
    const saved = await getSetting("honeypot_post");
    if (saved && (await ch.messages.fetch(saved).catch(() => null))) return;
    const m = await ch.send({
        embeds: [
            ctx
                .embed(COLORS.red)
                .setTitle("🚫 DO NOT TYPE IN THIS CHANNEL")
                .setDescription(
                    [
                        "This channel is a **trap for bots and raiders**. Real members never need to type here.",
                        "",
                        "**Anything sent here is punished automatically:**",
                        "> 1️⃣ First time: you are **kicked** and your recent messages are deleted",
                        "> 2️⃣ Second time: **7-day ban**",
                        "> 3️⃣ Third time: **permanent ban**",
                        "",
                        "-# The channel name changes every 12 hours. No matter what it says, the rule is the same: **don't type here.**",
                    ].join("\n"),
                ),
        ],
    });
    await setSetting("honeypot_post", m.id);
}

async function onMessage(msg, ctx) {
    if (!msg.guild || msg.channelId !== ctx.channels.honeypot || msg.author.bot) return;
    if (ctx.isBypassed(msg.member)) return;
    if (!(await securityOn("honeypot"))) return;
    await msg.delete().catch(() => {});

    const r = await q(
        `INSERT INTO honeypot_offences (user_id, count, last_at) VALUES ($1, 1, now())
    ON CONFLICT (user_id) DO UPDATE SET count = honeypot_offences.count + 1, last_at = now() RETURNING count`,
        [msg.author.id],
    );
    const n = r.rows[0].count;
    const reason = `Honeypot offence #${n}: typed in the do-not-type channel`;
    const invite = INVITE_URL;
    let action;
    if (n === 1) {
        action = "Softban (kicked, last 24h of messages deleted)";
        await msg.author
            .send(
                `You were removed from **${COMMUNITY_NAME}** for typing in a channel that says not to. You can rejoin: ${invite}\nDoing it again means a 7-day ban.`,
            )
            .catch(() => {});
        await ctx.guild.members.ban(msg.author.id, { reason, deleteMessageSeconds: 86400 }).catch(() => {});
        await ctx.guild.members.unban(msg.author.id, "Softban: unban").catch(() => {});
    } else if (n === 2) {
        action = "7-day ban";
        await msg.author
            .send(
                `You were banned from **${COMMUNITY_NAME}** for **7 days** for typing in the do-not-type channel again. Next time is permanent.`,
            )
            .catch(() => {});
        await ctx.guild.members.ban(msg.author.id, { reason, deleteMessageSeconds: 86400 }).catch(() => {});
        await q(
            "INSERT INTO temp_bans (user_id, until, reason) VALUES ($1, now() + interval '7 days', $2) ON CONFLICT (user_id) DO UPDATE SET until = EXCLUDED.until",
            [msg.author.id, reason],
        );
    } else {
        action = "Permanent ban";
        await msg.author
            .send(`You have been **permanently banned** from ${COMMUNITY_NAME} (third honeypot offence).`)
            .catch(() => {});
        await ctx.guild.members.ban(msg.author.id, { reason, deleteMessageSeconds: 86400 }).catch(() => {});
    }
    await q("INSERT INTO mod_cases (user_id, moderator_id, action, reason) VALUES ($1,$2,$3,$4)", [
        msg.author.id,
        null,
        `honeypot:${n}`,
        reason,
    ]);
    await ctx.send("log:security", {
        embeds: [
            ctx
                .embed(COLORS.red)
                .setTitle("🍯 Honeypot triggered")
                .setThumbnail(msg.author.displayAvatarURL())
                .addFields(
                    { name: "User", value: `${msg.author} (\`${msg.author.username}\` · ${msg.author.id})` },
                    { name: "Offence", value: `#${n}`, inline: true },
                    { name: "Action", value: action, inline: true },
                    { name: "Message", value: (msg.content || "*(no text)*").slice(0, 1000) },
                ),
        ],
    });
}

export default {
    name: "honeypot",
    async init(client, ctx) {
        await rotate(ctx);
        await ensurePost(ctx);
        setInterval(() => rotate(ctx), 10 * 60_000);
    },
    events: { messageCreate: onMessage },
};
