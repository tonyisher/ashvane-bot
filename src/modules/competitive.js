// Competitive: challenge someone, both confirm the result, Elo per mode, leaderboards in #comp-results.
// /challenge @player mode [first_to]  → Accept/Decline in #comp-challenges (expires in 30 min)
// /result match score                 → opponent confirms or disputes; disputes go to staff
// /comp profile | leaderboard | history | void | resolve | setelo
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, MessageFlags } from "discord.js";
import { GAME_MODES } from "../config/roles.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { ensurePanel } from "../lib/panels.js";

const START = 1000;
const K = 32;
const EXPIRE_MIN = 30;
const modeChoices = GAME_MODES.map((m) => ({ name: m, value: m }));

async function migrate() {
    await q(`CREATE TABLE IF NOT EXISTS comp_matches (id SERIAL PRIMARY KEY, mode TEXT NOT NULL, first_to INT NOT NULL DEFAULT 3,
    challenger_id TEXT NOT NULL, opponent_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', -- pending|accepted|reported|done|declined|expired|void|disputed
    reporter_id TEXT, winner_id TEXT, score TEXT, elo_change INT, message_id TEXT, created_at TIMESTAMPTZ DEFAULT now(), finished_at TIMESTAMPTZ)`);
    await q(
        "CREATE TABLE IF NOT EXISTS comp_ratings (user_id TEXT NOT NULL, mode TEXT NOT NULL, elo INT NOT NULL DEFAULT 1000, wins INT DEFAULT 0, losses INT DEFAULT 0, streak INT DEFAULT 0, PRIMARY KEY (user_id, mode))",
    );
}

const rating = async (uid, mode) =>
    (await q("SELECT * FROM comp_ratings WHERE user_id=$1 AND mode=$2", [uid, mode])).rows[0] || {
        user_id: uid,
        mode,
        elo: START,
        wins: 0,
        losses: 0,
        streak: 0,
    };
const rankName = (elo) =>
    elo >= 1600
        ? "💎 Diamond"
        : elo >= 1400
          ? "🟣 Platinum"
          : elo >= 1200
            ? "🥇 Gold"
            : elo >= 1050
              ? "🥈 Silver"
              : "🥉 Bronze";
const getMatch = async (id) => (await q("SELECT * FROM comp_matches WHERE id=$1", [Number(id)])).rows[0];
const canStaff = (ctx, m) => ctx.staffLevel(m) >= 2 || ctx.isBypassed(m);

async function editMatchMsg(ctx, m, payload) {
    const ch = ctx.channel("compchallenges");
    if (!ch || !m.message_id) return;
    const msg = await ch.messages.fetch(m.message_id).catch(() => null);
    if (msg) await msg.edit(payload).catch(() => {});
}

async function applyResult(ctx, m) {
    const loser = m.winner_id === m.challenger_id ? m.opponent_id : m.challenger_id;
    const [w, l] = await Promise.all([rating(m.winner_id, m.mode), rating(loser, m.mode)]);
    const expected = 1 / (1 + 10 ** ((l.elo - w.elo) / 400));
    const change = Math.max(1, Math.round(K * (1 - expected)));
    const up = (r, d, win) =>
        q(
            `INSERT INTO comp_ratings (user_id, mode, elo, wins, losses, streak) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (user_id, mode) DO UPDATE SET elo=$3, wins=$4, losses=$5, streak=$6`,
            [
                r.user_id,
                m.mode,
                r.elo + d,
                r.wins + (win ? 1 : 0),
                r.losses + (win ? 0 : 1),
                win ? Math.max(1, r.streak + 1) : Math.min(-1, r.streak - 1),
            ],
        );
    await up(w, change, true);
    await up(l, -change, false);
    const done = (
        await q(
            "UPDATE comp_matches SET status='done', elo_change=$2, winner_id=$3, score=$4, finished_at=now() WHERE id=$1 RETURNING *",
            [m.id, change, m.winner_id, m.score],
        )
    ).rows[0];
    const e = ctx
        .embed(COLORS.green)
        .setTitle(`🏁 Match #${m.id} · ${m.mode}`)
        .setDescription(
            [
                `🏆 **<@${m.winner_id}>** beat <@${loser}> **${m.score}**`,
                "",
                `<@${m.winner_id}>: ${w.elo} → **${w.elo + change}** (+${change}) ${rankName(w.elo + change)}`,
                `<@${loser}>: ${l.elo} → **${l.elo - change}** (-${change}) ${rankName(l.elo - change)}`,
            ].join("\n"),
        );
    await ctx.send("compresults", { embeds: [e], allowedMentions: { parse: [] } });
    await editMatchMsg(ctx, done, { embeds: [e], components: [] });
    await refreshBoard(ctx);
}

async function boardEmbed(ctx, mode) {
    const rows = (
        await q("SELECT * FROM comp_ratings WHERE mode=$1 AND wins+losses > 0 ORDER BY elo DESC LIMIT 10", [mode])
    ).rows;
    const medal = ["🥇", "🥈", "🥉"];
    return ctx
        .embed(COLORS.purple)
        .setTitle(`🏆 ${mode} leaderboard`)
        .setDescription(
            rows
                .map(
                    (r, n) => `${medal[n] || `**${n + 1}.**`} <@${r.user_id}> · **${r.elo}** · ${r.wins}W ${r.losses}L`,
                )
                .join("\n") || "No matches yet. Use `/challenge`!",
        );
}
async function refreshBoard(ctx) {
    const embeds = [];
    for (const m of GAME_MODES) embeds.push(await boardEmbed(ctx, m));
    await ensurePanel(ctx, "compboard", "compresults", { embeds, allowedMentions: { parse: [] } }).catch(() => {});
}

async function expire(ctx) {
    const old = (
        await q(
            `UPDATE comp_matches SET status='expired' WHERE status='pending' AND created_at < now() - interval '${EXPIRE_MIN} minutes' RETURNING *`,
        )
    ).rows;
    for (const m of old)
        await editMatchMsg(ctx, m, {
            embeds: [
                ctx
                    .embed(COLORS.grey)
                    .setDescription(
                        `⌛ Challenge #${m.id} (<@${m.challenger_id}> vs <@${m.opponent_id}>, ${m.mode}) expired.`,
                    ),
            ],
            components: [],
        });
}

const buttons = {
    async cp(i, ctx, action, id) {
        const m = await getMatch(id);
        if (!m) return i.reply({ content: "Match not found.", flags: MessageFlags.Ephemeral });
        if (action === "accept" || action === "decline") {
            if (i.user.id !== m.opponent_id)
                return i.reply({ content: "Only the challenged player can answer this.", flags: MessageFlags.Ephemeral });
            if (m.status !== "pending")
                return i.reply({ content: `This challenge is already ${m.status}.`, flags: MessageFlags.Ephemeral });
            const status = action === "accept" ? "accepted" : "declined";
            await q("UPDATE comp_matches SET status=$2 WHERE id=$1", [m.id, status]);
            return i.update({
                content: action === "accept" ? `<@${m.challenger_id}> <@${m.opponent_id}>` : null,
                embeds: [
                    ctx
                        .embed(action === "accept" ? COLORS.green : COLORS.grey)
                        .setTitle(`⚔️ Match #${m.id} · ${m.mode} · first to ${m.first_to}`)
                        .setDescription(
                            action === "accept"
                                ? `<@${m.challenger_id}> vs <@${m.opponent_id}>. **Accepted!** Play your match, then report it with \`/result match:${m.id}\`.`
                                : `<@${m.opponent_id}> declined the challenge.`,
                        ),
                ],
                components: [],
                allowedMentions: { users: action === "accept" ? [m.challenger_id] : [] },
            });
        }
        if (action === "confirm" || action === "dispute") {
            const other = m.reporter_id === m.challenger_id ? m.opponent_id : m.challenger_id;
            if (i.user.id !== other)
                return i.reply({
                    content: "Only the other player can confirm or dispute this result.",
                    flags: MessageFlags.Ephemeral,
                });
            if (m.status !== "reported") return i.reply({ content: `This match is ${m.status}.`, flags: MessageFlags.Ephemeral });
            if (action === "confirm") {
                await i.deferUpdate();
                return applyResult(ctx, m);
            }
            await q("UPDATE comp_matches SET status='disputed' WHERE id=$1", [m.id]);
            await ctx.send("staffchat", {
                embeds: [
                    ctx
                        .embed(COLORS.orange)
                        .setTitle(`⚠️ Disputed comp match #${m.id}`)
                        .setDescription(
                            `<@${m.challenger_id}> vs <@${m.opponent_id}> (${m.mode})\nReported: <@${m.winner_id}> won ${m.score}, disputed by ${i.user}.\nFix it with \`/comp resolve match:${m.id}\` or \`/comp void\`.`,
                        ),
                ],
            });
            return i.update({
                embeds: [
                    ctx
                        .embed(COLORS.orange)
                        .setDescription(
                            `⚠️ Match #${m.id} result disputed by ${i.user}. Staff will sort it out. Send proof (clips/screenshots) in a ticket.`,
                        ),
                ],
                components: [],
            });
        }
    },
};

const commands = [
    {
        data: new SlashCommandBuilder()
            .setName("challenge")
            .setDescription("Challenge someone to a ranked match")
            .addUserOption((o) => o.setName("player").setDescription("Who to challenge").setRequired(true))
            .addStringOption((o) =>
                o
                    .setName("mode")
                    .setDescription("Game mode")
                    .setRequired(true)
                    .addChoices(...modeChoices),
            )
            .addIntegerOption((o) =>
                o
                    .setName("first_to")
                    .setDescription("First to how many wins (default 3)")
                    .setMinValue(1)
                    .setMaxValue(10),
            ),
        async run(i, ctx) {
            const opp = i.options.getUser("player");
            const mode = i.options.getString("mode");
            const ft = i.options.getInteger("first_to") || 3;
            if (opp.bot || opp.id === i.user.id)
                return i.reply({ content: "Pick another (real) player.", flags: MessageFlags.Ephemeral });
            const oppMember = await ctx.guild.members.fetch(opp.id).catch(() => null);
            if (!oppMember) return i.reply({ content: "That player isn't in the server.", flags: MessageFlags.Ephemeral });
            const open = (
                await q(
                    "SELECT id FROM comp_matches WHERE status IN ('pending','accepted','reported') AND ((challenger_id=$1 AND opponent_id=$2) OR (challenger_id=$2 AND opponent_id=$1))",
                    [i.user.id, opp.id],
                )
            ).rows[0];
            if (open)
                return i.reply({ content: `You already have an open match with them (#${open.id}).`, flags: MessageFlags.Ephemeral });
            const ch = ctx.channel("compchallenges");
            if (!ch) return i.reply({ content: "The comp-challenges channel is missing.", flags: MessageFlags.Ephemeral });
            const m = (
                await q(
                    "INSERT INTO comp_matches (mode, first_to, challenger_id, opponent_id) VALUES ($1,$2,$3,$4) RETURNING *",
                    [mode, ft, i.user.id, opp.id],
                )
            ).rows[0];
            const [a, b] = await Promise.all([rating(i.user.id, mode), rating(opp.id, mode)]);
            const msg = await ch.send({
                content: `${opp}`,
                allowedMentions: { users: [opp.id] },
                embeds: [
                    ctx
                        .embed(COLORS.red)
                        .setTitle(`⚔️ Challenge #${m.id} · ${mode} · first to ${ft}`)
                        .setDescription(
                            `${i.user} (**${a.elo}**) challenged ${opp} (**${b.elo}**)!\n\n${opp}, accept <t:${Math.floor(Date.now() / 1000) + EXPIRE_MIN * 60}:R> or it expires.`,
                        ),
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`cp:accept:${m.id}`)
                            .setLabel("Accept")
                            .setEmoji("✅")
                            .setStyle(ButtonStyle.Success),
                        new ButtonBuilder()
                            .setCustomId(`cp:decline:${m.id}`)
                            .setLabel("Decline")
                            .setStyle(ButtonStyle.Secondary),
                    ),
                ],
            });
            await q("UPDATE comp_matches SET message_id=$2 WHERE id=$1", [m.id, msg.id]);
            return i.reply({ content: `✅ Challenge sent in ${ch}.`, flags: MessageFlags.Ephemeral });
        },
    },
    {
        data: new SlashCommandBuilder()
            .setName("result")
            .setDescription("Report the result of your ranked match")
            .addIntegerOption((o) => o.setName("match").setDescription("Match number").setRequired(true))
            .addStringOption((o) =>
                o
                    .setName("score")
                    .setDescription("YOUR score first, e.g. 3-1 (you won) or 1-3 (you lost)")
                    .setRequired(true)
                    .setMaxLength(7),
            ),
        async run(i, ctx) {
            const m = await getMatch(i.options.getInteger("match"));
            if (!m || ![m.challenger_id, m.opponent_id].includes(i.user.id))
                return i.reply({ content: "That isn't one of your matches.", flags: MessageFlags.Ephemeral });
            if (m.status !== "accepted")
                return i.reply({
                    content: `Match #${m.id} is ${m.status}; you can only report accepted matches.`,
                    flags: MessageFlags.Ephemeral,
                });
            const s = i.options.getString("score").match(/^(\d+)\s*[-:]\s*(\d+)$/);
            if (!s || s[1] === s[2])
                return i.reply({
                    content: "Score must look like `3-1`, your score first, and can't be a draw.",
                    flags: MessageFlags.Ephemeral,
                });
            const mine = Number(s[1]);
            const theirs = Number(s[2]);
            if (Math.max(mine, theirs) !== m.first_to)
                return i.reply({
                    content: `This match was first to ${m.first_to}, so the winner needs exactly ${m.first_to}.`,
                    flags: MessageFlags.Ephemeral,
                });
            const other = i.user.id === m.challenger_id ? m.opponent_id : m.challenger_id;
            const winner = mine > theirs ? i.user.id : other;
            const score = `${Math.max(mine, theirs)}-${Math.min(mine, theirs)}`;
            await q("UPDATE comp_matches SET status='reported', reporter_id=$2, winner_id=$3, score=$4 WHERE id=$1", [
                m.id,
                i.user.id,
                winner,
                score,
            ]);
            const ch = ctx.channel("compchallenges");
            const msg = await ch?.send({
                content: `<@${other}>`,
                allowedMentions: { users: [other] },
                embeds: [
                    ctx
                        .embed(COLORS.blue)
                        .setTitle(`📋 Match #${m.id} result`)
                        .setDescription(
                            `${i.user} reported: **<@${winner}> won ${score}** (${m.mode}).\n<@${other}>, is that right?`,
                        ),
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`cp:confirm:${m.id}`)
                            .setLabel("Confirm")
                            .setEmoji("✅")
                            .setStyle(ButtonStyle.Success),
                        new ButtonBuilder()
                            .setCustomId(`cp:dispute:${m.id}`)
                            .setLabel("Dispute")
                            .setEmoji("⚠️")
                            .setStyle(ButtonStyle.Danger),
                    ),
                ],
            });
            if (msg) await q("UPDATE comp_matches SET message_id=$2 WHERE id=$1", [m.id, msg.id]);
            return i.reply({ content: `✅ Reported. <@${other}> needs to confirm it.`, flags: MessageFlags.Ephemeral });
        },
    },
    {
        data: new SlashCommandBuilder()
            .setName("comp")
            .setDescription("Competitive stats and staff tools")
            .addSubcommand((s) =>
                s
                    .setName("profile")
                    .setDescription("Ranked stats")
                    .addUserOption((o) => o.setName("player").setDescription("Player")),
            )
            .addSubcommand((s) =>
                s
                    .setName("leaderboard")
                    .setDescription("Top 10 for a mode")
                    .addStringOption((o) =>
                        o
                            .setName("mode")
                            .setDescription("Mode")
                            .setRequired(true)
                            .addChoices(...modeChoices),
                    ),
            )
            .addSubcommand((s) =>
                s
                    .setName("history")
                    .setDescription("Recent matches")
                    .addUserOption((o) => o.setName("player").setDescription("Player")),
            )
            .addSubcommand((s) =>
                s
                    .setName("void")
                    .setDescription("Staff: cancel a match")
                    .addIntegerOption((o) => o.setName("match").setDescription("Match").setRequired(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("resolve")
                    .setDescription("Staff: set the result of a disputed match")
                    .addIntegerOption((o) => o.setName("match").setDescription("Match").setRequired(true))
                    .addUserOption((o) => o.setName("winner").setDescription("Winner").setRequired(true))
                    .addStringOption((o) => o.setName("score").setDescription("e.g. 3-1").setRequired(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("setelo")
                    .setDescription("Staff: set someone's Elo")
                    .addUserOption((o) => o.setName("player").setDescription("Player").setRequired(true))
                    .addStringOption((o) =>
                        o
                            .setName("mode")
                            .setDescription("Mode")
                            .setRequired(true)
                            .addChoices(...modeChoices),
                    )
                    .addIntegerOption((o) =>
                        o.setName("elo").setDescription("New Elo").setRequired(true).setMinValue(0).setMaxValue(5000),
                    ),
            ),
        async run(i, ctx) {
            const sub = i.options.getSubcommand();
            if (sub === "profile") {
                const u = i.options.getUser("player") || i.user;
                const rows = (await q("SELECT * FROM comp_ratings WHERE user_id=$1", [u.id])).rows;
                const lines = GAME_MODES.map((md) => {
                    const r = rows.find((x) => x.mode === md);
                    return r
                        ? `**${md}:** ${r.elo} ${rankName(r.elo)} · ${r.wins}W ${r.losses}L${r.streak > 1 ? ` · 🔥 ${r.streak}` : ""}`
                        : `**${md}:** unranked`;
                });
                return i.reply({
                    embeds: [
                        ctx
                            .embed(COLORS.purple)
                            .setAuthor({ name: `${u.username}'s ranked stats`, iconURL: u.displayAvatarURL() })
                            .setDescription(lines.join("\n")),
                    ],
                });
            }
            if (sub === "leaderboard")
                return i.reply({
                    embeds: [await boardEmbed(ctx, i.options.getString("mode"))],
                    allowedMentions: { parse: [] },
                });
            if (sub === "history") {
                const u = i.options.getUser("player") || i.user;
                const rows = (
                    await q(
                        "SELECT * FROM comp_matches WHERE status='done' AND (challenger_id=$1 OR opponent_id=$1) ORDER BY finished_at DESC LIMIT 10",
                        [u.id],
                    )
                ).rows;
                return i.reply({
                    allowedMentions: { parse: [] },
                    embeds: [
                        ctx
                            .embed(COLORS.purple)
                            .setTitle(`📜 ${u.username}'s recent matches`)
                            .setDescription(
                                rows
                                    .map((m) => {
                                        const won = m.winner_id === u.id;
                                        const opp = m.challenger_id === u.id ? m.opponent_id : m.challenger_id;
                                        return `${won ? "✅" : "❌"} #${m.id} ${m.mode} vs <@${opp}> · ${m.score} · ${won ? "+" : "-"}${m.elo_change}`;
                                    })
                                    .join("\n") || "No matches yet.",
                            ),
                    ],
                });
            }
            if (!canStaff(ctx, i.member)) return i.reply({ content: "Moderators and above only.", flags: MessageFlags.Ephemeral });
            if (sub === "setelo") {
                const u = i.options.getUser("player");
                const md = i.options.getString("mode");
                const elo = i.options.getInteger("elo");
                await q(
                    "INSERT INTO comp_ratings (user_id, mode, elo) VALUES ($1,$2,$3) ON CONFLICT (user_id, mode) DO UPDATE SET elo=$3",
                    [u.id, md, elo],
                );
                await ctx.send("log:mod", {
                    embeds: [ctx.embed(COLORS.blue).setDescription(`🏁 ${i.user} set ${u}'s ${md} Elo to ${elo}`)],
                });
                await refreshBoard(ctx);
                return i.reply({ content: `✅ ${u} now has ${elo} Elo in ${md}.`, flags: MessageFlags.Ephemeral });
            }
            const m = await getMatch(i.options.getInteger("match"));
            if (!m) return i.reply({ content: "Match not found.", flags: MessageFlags.Ephemeral });
            if (m.status === "done")
                return i.reply({ content: "That match is already finished and rated.", flags: MessageFlags.Ephemeral });
            if (sub === "void") {
                await q("UPDATE comp_matches SET status='void' WHERE id=$1", [m.id]);
                await editMatchMsg(ctx, m, {
                    embeds: [ctx.embed(COLORS.grey).setDescription(`🚫 Match #${m.id} was cancelled by staff.`)],
                    components: [],
                });
                return i.reply({ content: `✅ Match #${m.id} voided.`, flags: MessageFlags.Ephemeral });
            }
            if (sub === "resolve") {
                const w = i.options.getUser("winner");
                if (![m.challenger_id, m.opponent_id].includes(w.id))
                    return i.reply({ content: "The winner must be one of the two players.", flags: MessageFlags.Ephemeral });
                const s = i.options.getString("score").match(/^(\d+)\s*[-:]\s*(\d+)$/);
                if (!s) return i.reply({ content: "Score like `3-1`.", flags: MessageFlags.Ephemeral });
                await i.deferReply({ flags: MessageFlags.Ephemeral });
                await applyResult(ctx, {
                    ...m,
                    winner_id: w.id,
                    score: `${Math.max(+s[1], +s[2])}-${Math.min(+s[1], +s[2])}`,
                });
                return i.editReply(`✅ Match #${m.id} resolved.`);
            }
        },
    },
];

export default {
    name: "competitive",
    async init(client, ctx) {
        await migrate();
        await refreshBoard(ctx);
        setInterval(() => expire(ctx).catch((e) => log.error("comp expire", e)), 60_000);
    },
    buttons,
    commands,
};
