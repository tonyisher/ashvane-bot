// Levels 1–15 from chatting. 15–25 XP per message (once a minute), Tag User earns 1.5×.
// Level 5 / 10 / 15 roles; Level 15 unlocks self-promotion.
import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import { COMMUNITY_NAME } from "../config/brand.js";
import { BRAND, brandGradient, circleImage, createCanvas, fitText, img, rr } from "../lib/canvas.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";

export const MAX_LEVEL = 15;
const COOLDOWN = 60_000;
const NO_XP_CHANNELS = ["counting", "honeypot", "botcmds"];
const ROLE_REWARDS = { 5: "level5", 10: "level10", 15: "level15" };
/** XP needed to go from level n to n+1. */
export const xpFor = (n) => 5 * n * n + 50 * n + 100;
export function levelFromXp(xp) {
    let lvl = 0,
        left = xp;
    while (lvl < MAX_LEVEL && left >= xpFor(lvl)) {
        left -= xpFor(lvl);
        lvl++;
    }
    return { level: lvl, into: left, need: lvl >= MAX_LEVEL ? 0 : xpFor(lvl) };
}

const last = new Map();
async function migrate() {
    await q(
        "CREATE TABLE IF NOT EXISTS levels (user_id TEXT PRIMARY KEY, xp INT NOT NULL DEFAULT 0, level INT NOT NULL DEFAULT 0, messages INT NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ DEFAULT now())",
    );

    // One-time safety backup of the levels aggregate before adding message-event tracking.
    // Additive only: copies existing rows once; never modifies or deletes source data.
    await q("CREATE TABLE IF NOT EXISTS levels_backup_pre_message_events (LIKE levels INCLUDING ALL)");
    await q(`
        INSERT INTO levels_backup_pre_message_events (user_id, xp, level, messages, updated_at)
        SELECT user_id, xp, level, messages, updated_at FROM levels
        WHERE NOT EXISTS (SELECT 1 FROM levels_backup_pre_message_events LIMIT 1)
    `);

    // Tracks when each counted message was sent so period leaderboards (24h/7d/30d) work.
    // Additive only: no existing data is modified; all-time leaderboard still uses levels.messages.
    await q(
        "CREATE TABLE IF NOT EXISTS message_events (id BIGSERIAL PRIMARY KEY, user_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())",
    );
    await q("CREATE INDEX IF NOT EXISTS idx_message_events_created_at ON message_events (created_at DESC)");
    await q(
        "CREATE INDEX IF NOT EXISTS idx_message_events_user_created_at ON message_events (user_id, created_at DESC)",
    );
}

async function syncRoles(member, level, ctx) {
    for (const [lvl, key] of Object.entries(ROLE_REWARDS)) {
        const id = ctx.role(key);
        if (!id) continue;
        const should = level >= Number(lvl);
        if (should && !member.roles.cache.has(id)) await member.roles.add(id, `Reached level ${lvl}`).catch(() => {});
    }
}

async function onMessage(msg, ctx) {
    if (!msg.guild || msg.guild.id !== ctx.guild.id || msg.author.bot || !msg.member) return;
    if (NO_XP_CHANNELS.some((k) => ctx.channels[k] === msg.channelId)) return;
    if (msg.content.length < 2 && !msg.attachments.size) return;

    // Record one event per qualifying message for period leaderboards (matches levels.messages semantics).
    await q("INSERT INTO message_events (user_id) VALUES ($1)", [msg.author.id]);

    const now = Date.now();
    if (now - (last.get(msg.author.id) || 0) < COOLDOWN) {
        await q(
            "INSERT INTO levels (user_id, messages) VALUES ($1, 1) ON CONFLICT (user_id) DO UPDATE SET messages = levels.messages + 1",
            [msg.author.id],
        );
        return;
    }
    last.set(msg.author.id, now);
    let gain = 15 + Math.floor(Math.random() * 11);
    if (ctx.has(msg.member, "taguser")) gain = Math.round(gain * 1.5);
    const row = (
        await q(
            `INSERT INTO levels (user_id, xp, messages) VALUES ($1, $2, 1)
    ON CONFLICT (user_id) DO UPDATE SET xp = levels.xp + $2, messages = levels.messages + 1, updated_at = now() RETURNING xp, level`,
            [msg.author.id, gain],
        )
    ).rows[0];
    const { level } = levelFromXp(row.xp);
    if (level > row.level) {
        await q("UPDATE levels SET level=$2 WHERE user_id=$1", [msg.author.id, level]);
        await syncRoles(msg.member, level, ctx);
        const unlocked =
            level === 15
                ? `\n🎉 You unlocked ${ctx.channel("selfpromo") ?? "#self-promotion"}!`
                : ROLE_REWARDS[level] && ctx.role(ROLE_REWARDS[level])
                  ? `\nYou got the <@&${ctx.role(ROLE_REWARDS[level])}> role!`
                  : "";
        const card = await rankCard(msg.member, row.xp, ctx).catch(() => null);
        await ctx.send("levelup", {
            content: `${msg.author}`,
            embeds: [
                ctx
                    .embed(COLORS.brand)
                    .setDescription(
                        `🆙 **Level up!** ${msg.author} is now **level ${level}**${level === MAX_LEVEL ? " (max level!)" : ""}.${unlocked}`,
                    )
                    .setImage(card ? "attachment://rank.png" : null),
            ],
            files: card ? [card] : [],
            allowedMentions: { users: [msg.author.id] },
        });
    }
}

async function rankOf(userId) {
    return Number(
        (
            await q(
                "SELECT COUNT(*)+1 AS r FROM levels WHERE xp > (SELECT COALESCE((SELECT xp FROM levels WHERE user_id=$1),0))",
                [userId],
            )
        ).rows[0].r,
    );
}

export async function rankCard(member, xp, ctx, rank = null) {
    const W = 934,
        H = 282;
    const cv = createCanvas(W, H);
    const c = cv.getContext("2d");
    c.fillStyle = BRAND.bg;
    rr(c, 0, 0, W, H, 28);
    c.fill();
    const glow = c.createRadialGradient(W - 120, 0, 10, W - 120, 0, 420);
    glow.addColorStop(0, "rgba(176,38,255,.35)");
    glow.addColorStop(1, "rgba(176,38,255,0)");
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
    c.fillStyle = BRAND.panel;
    rr(c, 20, 20, W - 40, H - 40, 22);
    c.fill();
    const av = await img(member.displayAvatarURL({ extension: "png", size: 256 }));
    circleImage(c, av, 141, H / 2, 92, [BRAND.cyan, BRAND.purple]);
    const { level, into, need } = levelFromXp(xp);
    rank ??= await rankOf(member.id);
    c.fillStyle = BRAND.text;
    fitText(c, member.displayName, 430, 44, "Lato Black");
    c.fillText(member.displayName, 270, 110);
    c.fillStyle = BRAND.muted;
    c.font = '22px "Lato"';
    c.fillText(`@${member.user.username}`, 272, 142);
    c.textAlign = "right";
    c.font = '24px "Lato Bold"';
    c.fillStyle = BRAND.muted;
    c.fillText("RANK", W - 330, 78);
    c.font = '44px "Lato Black"';
    c.fillStyle = BRAND.text;
    c.fillText(`#${rank}`, W - 225, 82);
    c.font = '24px "Lato Bold"';
    c.fillStyle = BRAND.muted;
    c.fillText("LEVEL", W - 120, 78);
    c.font = '44px "Lato Black"';
    c.fillStyle = brandGradient(c, W - 140, 0, W - 40, 0);
    c.fillText(String(level), W - 52, 82);
    // progress bar
    const bx = 270,
        by = 180,
        bw = W - 270 - 60,
        bh = 34;
    c.fillStyle = "#2a2840";
    rr(c, bx, by, bw, bh, bh / 2);
    c.fill();
    const pct = need ? Math.max(0.03, into / need) : 1;
    c.fillStyle = brandGradient(c, bx, 0, bx + bw, 0);
    rr(c, bx, by, bw * pct, bh, bh / 2);
    c.fill();
    c.font = '22px "Lato Bold"';
    c.fillStyle = BRAND.text;
    c.fillText(need ? `${into} / ${need} XP` : "MAX LEVEL", W - 60, by - 12);
    c.textAlign = "left";
    return new AttachmentBuilder(await cv.encode("png"), { name: "rank.png" });
}

/** Period windows never exceed 30 days, so events older than that are only dead weight. */
const MESSAGE_EVENT_RETENTION_DAYS = 31;

async function pruneMessageEvents() {
    await q(`DELETE FROM message_events WHERE created_at < now() - interval '${MESSAGE_EVENT_RETENTION_DAYS} days'`);
}

const PERIODS = {
    "24h": { label: "last 24 hours", since: "24 hours" },
    "7d": { label: "last 7 days", since: "7 days" },
    "30d": { label: "last 30 days", since: "30 days" },
    all: { label: "all time", since: null },
};

function periodWhere(since) {
    // Parameterized interval (no string interpolation of user input).
    return since ? "WHERE created_at >= now() - ($1::text || ' ago')::interval" : "";
}

const commands = [
    {
        data: new SlashCommandBuilder()
            .setName("rank")
            .setDescription("Show your level card (or someone else's)")
            .addUserOption((o) => o.setName("member").setDescription("Member")),
        async run(i, ctx) {
            await i.deferReply();
            const u = i.options.getUser("member") || i.user;
            const m = await ctx.guild.members.fetch(u.id).catch(() => null);
            if (!m) return i.editReply("Member not found.");
            const row = (await q("SELECT xp FROM levels WHERE user_id=$1", [u.id])).rows[0];
            return i.editReply({ files: [await rankCard(m, row?.xp || 0, ctx)] });
        },
    },
    {
        data: new SlashCommandBuilder()
            .setName("leaderboard")
            .setDescription("Top chatters by messages sent (defaults to all time)")
            .addStringOption((o) =>
                o
                    .setName("period")
                    .setDescription("Time period to rank by")
                    .addChoices(
                        { name: "Last 24 hours", value: "24h" },
                        { name: "Last 7 days", value: "7d" },
                        { name: "Last 30 days", value: "30d" },
                        { name: "All time", value: "all" },
                    ),
            )
            .addBooleanOption((o) =>
                o.setName("public").setDescription("Post the leaderboard publicly (default: only you can see it)"),
            ),
        async run(i, ctx) {
            const periodKey = i.options.getString("period") || "all";
            const isPublic = i.options.getBoolean("public") === true;
            const period = PERIODS[periodKey] || PERIODS.all;
            const params = period.since ? [period.since] : [];
            const where = periodWhere(period.since);

            let rows;
            if (period.since) {
                // Period view: count recorded message events in the window.
                rows = (
                    await q(
                        `SELECT user_id, COUNT(*)::int AS messages
             FROM message_events ${where}
             GROUP BY user_id ORDER BY messages DESC LIMIT 10`,
                        params,
                    )
                ).rows;
            } else {
                // All-time view: use the durable aggregate (includes history before event tracking).
                rows = (await q("SELECT user_id, messages, xp FROM levels ORDER BY messages DESC, xp DESC LIMIT 10"))
                    .rows;
            }

            const totalRow = period.since
                ? (await q(`SELECT COUNT(*)::int AS c FROM message_events ${where}`, params)).rows[0]
                : (await q("SELECT COALESCE(SUM(messages),0)::int AS c FROM levels")).rows[0];
            const total = totalRow?.c ?? 0;

            const medal = [":first_place:", ":second_place:", ":third_place:"];
            const lines = rows.map((r, n) => {
                const count = Number(r.messages ?? 0);
                const label = count === 1 ? "message" : "messages";
                return `${medal[n] || `**${n + 1}.**`} <@${r.user_id}>: **${count.toLocaleString("en-US")}** ${label}`;
            });

            const embed = ctx
                .embed(COLORS.brand)
                .setAuthor({ name: COMMUNITY_NAME, iconURL: ctx.guild.iconURL() ?? undefined })
                .setTitle(":medal: Message Leaderboard")
                .setDescription(
                    (lines.join("\n") || "No messages counted in this period yet.") +
                        `\n\n*${period.label} • ${total.toLocaleString("en-US")} messages counted*`,
                )
                .setFooter({ text: `${COMMUNITY_NAME} • /leaderboard` });

            return i.reply({
                embeds: [embed],
                allowedMentions: { parse: [] },
                ...(isPublic ? {} : { flags: MessageFlags.Ephemeral }),
            });
        },
    },
    {
        data: new SlashCommandBuilder()
            .setName("setlevel")
            .setDescription("Admin: set a member's level")
            .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
            .addIntegerOption((o) =>
                o.setName("level").setDescription("Level 0–15").setMinValue(0).setMaxValue(MAX_LEVEL).setRequired(true),
            ),
        async run(i, ctx) {
            if (ctx.staffLevel(i.member) < 3 && !ctx.isBypassed(i.member))
                return i.reply({ content: "Admins and above only.", flags: MessageFlags.Ephemeral });
            const u = i.options.getUser("member");
            const lvl = i.options.getInteger("level");
            let xp = 0;
            for (let n = 0; n < lvl; n++) xp += xpFor(n);
            await q(
                "INSERT INTO levels (user_id, xp, level) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO UPDATE SET xp=$2, level=$3",
                [u.id, xp, lvl],
            );
            const m = await ctx.guild.members.fetch(u.id).catch(() => null);
            if (m) {
                await syncRoles(m, lvl, ctx);
                for (const [l, key] of Object.entries(ROLE_REWARDS))
                    if (lvl < Number(l) && ctx.role(key) && m.roles.cache.has(ctx.role(key)))
                        await m.roles.remove(ctx.role(key)).catch(() => {});
            }
            return i.reply({ content: `✅ ${u} is now level ${lvl}.`, flags: MessageFlags.Ephemeral });
        },
    },
];

export default {
    name: "levels",
    async init() {
        await migrate();
        await pruneMessageEvents().catch((e) => log.error("message events prune", e));
        setInterval(() => pruneMessageEvents().catch((e) => log.error("message events prune", e)), 24 * 60 * 60 * 1000);
    },
    events: { messageCreate: (m, ctx) => onMessage(m, ctx).catch((e) => log.error("levels", e)) },
    commands,
};
