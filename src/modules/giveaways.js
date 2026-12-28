// Giveaways: /giveaway start|end|reroll|list. Enter with a button; optional level / role requirement; boosters get 2 entries.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, MessageFlags } from "discord.js";
import { COMMUNITY_NAME } from "../config/brand.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { levelFromXp } from "./levels.js";

async function migrate() {
    await q(`CREATE TABLE IF NOT EXISTS giveaways (id SERIAL PRIMARY KEY, channel_id TEXT, message_id TEXT, host_id TEXT NOT NULL, prize TEXT NOT NULL,
    winners INT NOT NULL DEFAULT 1, ends_at TIMESTAMPTZ NOT NULL, min_level INT DEFAULT 0, role_id TEXT, ended BOOLEAN DEFAULT FALSE, winner_ids TEXT[] DEFAULT '{}', created_at TIMESTAMPTZ DEFAULT now())`);
    await q(
        "CREATE TABLE IF NOT EXISTS giveaway_entries (giveaway_id INT REFERENCES giveaways(id) ON DELETE CASCADE, user_id TEXT, PRIMARY KEY (giveaway_id, user_id))",
    );
}

/** "1d 2h 30m", "45m", "2h" -> ms */
export function parseDuration(s) {
    let ms = 0;
    const re = /(\d+)\s*(w|d|h|m|s)/gi;
    let m;
    const unit = { w: 604800e3, d: 86400e3, h: 3600e3, m: 60e3, s: 1e3 };
    while ((m = re.exec(s))) ms += Number(m[1]) * unit[m[2].toLowerCase()];
    return ms;
}

const ts = (d) => Math.floor(new Date(d).getTime() / 1000);
const count = async (id) =>
    Number((await q("SELECT COUNT(*) c FROM giveaway_entries WHERE giveaway_id=$1", [id])).rows[0].c);

function view(ctx, g, entries) {
    const req = [g.min_level ? `🆙 Level **${g.min_level}+**` : "", g.role_id ? `🎭 Needs <@&${g.role_id}>` : ""]
        .filter(Boolean)
        .join("\n");
    const e = ctx
        .embed(g.ended ? COLORS.grey : COLORS.purple)
        .setTitle(`🎁 ${g.prize}`)
        .setDescription(
            [
                g.ended ? `**Ended** <t:${ts(g.ends_at)}:R>` : `Ends <t:${ts(g.ends_at)}:R> (<t:${ts(g.ends_at)}:f>)`,
                `**Hosted by:** <@${g.host_id}>`,
                `**Winners:** ${g.winners}`,
                `**Entries:** ${entries}`,
                req ? `\n**Requirements**\n${req}` : "",
                g.ended
                    ? `\n🏆 **Winner${g.winner_ids.length === 1 ? "" : "s"}:** ${g.winner_ids.length ? g.winner_ids.map((w) => `<@${w}>`).join(", ") : "Nobody entered."}`
                    : "\n💎 Server Boosters get **2 entries**.",
            ]
                .filter(Boolean)
                .join("\n"),
        )
        .setFooter({ text: `Giveaway #${g.id}` });
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`gw:enter:${g.id}`)
            .setLabel(g.ended ? "Ended" : "Enter")
            .setEmoji("🎉")
            .setStyle(ButtonStyle.Success)
            .setDisabled(g.ended),
        new ButtonBuilder()
            .setCustomId(`gw:leave:${g.id}`)
            .setLabel("Leave")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(g.ended),
    );
    return { embeds: [e], components: [row] };
}

async function refresh(ctx, g) {
    const ch = ctx.guild.channels.cache.get(g.channel_id);
    if (!ch) return;
    const msg = await ch.messages.fetch(g.message_id).catch(() => null);
    if (msg) await msg.edit(view(ctx, g, await count(g.id))).catch(() => {});
}

async function draw(ctx, g, n = g.winners, exclude = []) {
    const entries = (await q("SELECT user_id FROM giveaway_entries WHERE giveaway_id=$1", [g.id])).rows
        .map((r) => r.user_id)
        .filter((u) => !exclude.includes(u));
    const pool = [];
    for (const u of entries) {
        const m = await ctx.guild.members.fetch(u).catch(() => null);
        if (!m) continue; // left the server
        pool.push(u);
        if (m.premiumSince) pool.push(u); // boosters: 2 tickets
    }
    const winners = [];
    while (winners.length < n && pool.length) {
        const pick = pool[Math.floor(Math.random() * pool.length)];
        winners.push(pick);
        for (let k = pool.length - 1; k >= 0; k--) if (pool[k] === pick) pool.splice(k, 1);
    }
    return winners;
}

async function end(ctx, g) {
    if (g.ended) return g;
    const winners = await draw(ctx, g);
    g = (
        await q(
            "UPDATE giveaways SET ended=TRUE, winner_ids=$2, ends_at=LEAST(ends_at, now()) WHERE id=$1 RETURNING *",
            [g.id, winners],
        )
    ).rows[0];
    await refresh(ctx, g);
    const ch = ctx.guild.channels.cache.get(g.channel_id);
    if (ch)
        await ch
            .send({
                content: winners.length
                    ? `🎉 Congratulations ${winners.map((w) => `<@${w}>`).join(", ")}! You won **${g.prize}**! Open a ticket to claim it.`
                    : `😔 Nobody entered the **${g.prize}** giveaway.`,
                allowedMentions: { users: winners },
                reply: { messageReference: g.message_id, failIfNotExists: false },
            })
            .catch(() => {});
    for (const w of winners)
        await ctx.client.users
            .send(w, `🎉 You won **${g.prize}** in ${COMMUNITY_NAME}! Open a ticket to claim it.`)
            .catch(() => {});
    await ctx.send("log:mod", {
        embeds: [
            ctx
                .embed(COLORS.purple)
                .setTitle("🎁 Giveaway ended")
                .setDescription(
                    `**${g.prize}** (#${g.id})\nWinners: ${winners.map((w) => `<@${w}>`).join(", ") || "none"}`,
                ),
        ],
    });
    return g;
}

async function tick(ctx) {
    const due = (await q("SELECT * FROM giveaways WHERE NOT ended AND ends_at <= now()")).rows;
    for (const g of due) await end(ctx, g).catch((e) => log.error("giveaway end", e));
}

const canHost = (ctx, m) => ctx.staffLevel(m) >= 2 || ctx.isBypassed(m) || ctx.has(m, "partnermgr");

const buttons = {
    async gw(i, ctx, action, id) {
        const g = (await q("SELECT * FROM giveaways WHERE id=$1", [Number(id)])).rows[0];
        if (!g) return i.reply({ content: "This giveaway no longer exists.", flags: MessageFlags.Ephemeral });
        if (g.ended) return i.reply({ content: "This giveaway has ended.", flags: MessageFlags.Ephemeral });
        if (action === "leave") {
            const r = await q("DELETE FROM giveaway_entries WHERE giveaway_id=$1 AND user_id=$2", [g.id, i.user.id]);
            await i.reply({
                content: r.rowCount ? "👋 You left the giveaway." : "You weren't entered.",
                flags: MessageFlags.Ephemeral,
            });
            return refresh(ctx, g);
        }
        if (g.role_id && !i.member.roles.cache.has(g.role_id))
            return i.reply({ content: `❌ You need the <@&${g.role_id}> role to enter.`, flags: MessageFlags.Ephemeral });
        if (g.min_level) {
            const xp = (await q("SELECT xp FROM levels WHERE user_id=$1", [i.user.id])).rows[0]?.xp || 0;
            const lvl = levelFromXp(xp).level;
            if (lvl < g.min_level)
                return i.reply({
                    content: `❌ You need level **${g.min_level}** to enter (you're level ${lvl}). Keep chatting!`,
                    flags: MessageFlags.Ephemeral,
                });
        }
        const r = await q("INSERT INTO giveaway_entries VALUES ($1,$2) ON CONFLICT DO NOTHING", [g.id, i.user.id]);
        await i.reply({
            content: r.rowCount
                ? `🎉 You're in! Good luck${i.member.premiumSince ? " (2 entries as a booster 💎)" : ""}.`
                : "You're already entered. Press **Leave** to leave.",
            flags: MessageFlags.Ephemeral,
        });
        return refresh(ctx, g);
    },
};

const commands = [
    {
        data: new SlashCommandBuilder()
            .setName("giveaway")
            .setDescription("Run giveaways")
            .addSubcommand((s) =>
                s
                    .setName("start")
                    .setDescription("Start a giveaway")
                    .addStringOption((o) =>
                        o.setName("prize").setDescription("What they win").setRequired(true).setMaxLength(200),
                    )
                    .addStringOption((o) =>
                        o.setName("duration").setDescription("e.g. 1d, 12h, 30m, 1d 6h").setRequired(true),
                    )
                    .addIntegerOption((o) =>
                        o
                            .setName("winners")
                            .setDescription("Number of winners (default 1)")
                            .setMinValue(1)
                            .setMaxValue(20),
                    )
                    .addIntegerOption((o) =>
                        o.setName("min_level").setDescription("Minimum level to enter").setMinValue(1).setMaxValue(15),
                    )
                    .addRoleOption((o) => o.setName("required_role").setDescription("Role needed to enter"))
                    .addBooleanOption((o) => o.setName("ping").setDescription("Ping the Giveaways role (default yes)"))
                    .addChannelOption((o) => o.setName("channel").setDescription("Where to post (default #giveaways)")),
            )
            .addSubcommand((s) =>
                s
                    .setName("end")
                    .setDescription("End a giveaway now")
                    .addIntegerOption((o) => o.setName("id").setDescription("Giveaway #").setRequired(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("reroll")
                    .setDescription("Pick new winner(s)")
                    .addIntegerOption((o) => o.setName("id").setDescription("Giveaway #").setRequired(true))
                    .addIntegerOption((o) =>
                        o
                            .setName("count")
                            .setDescription("How many to reroll (default 1)")
                            .setMinValue(1)
                            .setMaxValue(20),
                    ),
            )
            .addSubcommand((s) => s.setName("list").setDescription("Show running giveaways")),
        async run(i, ctx) {
            if (!canHost(ctx, i.member))
                return i.reply({ content: "Only Moderators and above can run giveaways.", flags: MessageFlags.Ephemeral });
            const sub = i.options.getSubcommand();
            if (sub === "list") {
                const rows = (await q("SELECT * FROM giveaways WHERE NOT ended ORDER BY ends_at")).rows;
                return i.reply({
                    flags: MessageFlags.Ephemeral,
                    embeds: [
                        ctx
                            .embed(COLORS.purple)
                            .setTitle("🎁 Running giveaways")
                            .setDescription(
                                rows
                                    .map(
                                        (g) =>
                                            `**#${g.id}** ${g.prize}: ends <t:${ts(g.ends_at)}:R> · [jump](https://discord.com/channels/${ctx.guild.id}/${g.channel_id}/${g.message_id})`,
                                    )
                                    .join("\n") || "None right now.",
                            ),
                    ],
                });
            }
            if (sub === "start") {
                const ms = parseDuration(i.options.getString("duration"));
                if (ms < 60e3 || ms > 60 * 86400e3)
                    return i.reply({
                        content: "❌ Duration must be between 1 minute and 60 days, e.g. `1d 12h`.",
                        flags: MessageFlags.Ephemeral,
                    });
                const ch = i.options.getChannel("channel") || ctx.channel("giveaways");
                if (!ch?.isTextBased?.()) return i.reply({ content: "❌ No giveaway channel found.", flags: MessageFlags.Ephemeral });
                const g = (
                    await q(
                        "INSERT INTO giveaways (channel_id, host_id, prize, winners, ends_at, min_level, role_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
                        [
                            ch.id,
                            i.user.id,
                            i.options.getString("prize"),
                            i.options.getInteger("winners") || 1,
                            new Date(Date.now() + ms),
                            i.options.getInteger("min_level") || 0,
                            i.options.getRole("required_role")?.id || null,
                        ],
                    )
                ).rows[0];
                const ping = i.options.getBoolean("ping") !== false && ctx.role("pgiveaway");
                const msg = await ch.send({
                    content: ping ? `<@&${ctx.role("pgiveaway")}>` : undefined,
                    ...view(ctx, g, 0),
                    allowedMentions: { roles: ping ? [ctx.role("pgiveaway")] : [] },
                });
                await q("UPDATE giveaways SET message_id=$2 WHERE id=$1", [g.id, msg.id]);
                return i.reply({ content: `✅ Giveaway **#${g.id}** started in ${ch}.`, flags: MessageFlags.Ephemeral });
            }
            const g = (await q("SELECT * FROM giveaways WHERE id=$1", [i.options.getInteger("id")])).rows[0];
            if (!g) return i.reply({ content: "❌ No giveaway with that number.", flags: MessageFlags.Ephemeral });
            if (sub === "end") {
                if (g.ended) return i.reply({ content: "That giveaway already ended.", flags: MessageFlags.Ephemeral });
                await i.deferReply({ flags: MessageFlags.Ephemeral });
                await end(ctx, g);
                return i.editReply("✅ Ended.");
            }
            if (sub === "reroll") {
                if (!g.ended) return i.reply({ content: "End the giveaway first.", flags: MessageFlags.Ephemeral });
                await i.deferReply({ flags: MessageFlags.Ephemeral });
                const fresh = await draw(ctx, g, i.options.getInteger("count") || 1, g.winner_ids);
                if (!fresh.length) return i.editReply("Nobody else is left to pick.");
                await q("UPDATE giveaways SET winner_ids = winner_ids || $2 WHERE id=$1", [g.id, fresh]);
                const ch = ctx.guild.channels.cache.get(g.channel_id);
                await ch?.send({
                    content: `🔁 Reroll! New winner${fresh.length > 1 ? "s" : ""} for **${g.prize}**: ${fresh.map((w) => `<@${w}>`).join(", ")} 🎉`,
                    allowedMentions: { users: fresh },
                });
                return i.editReply(`✅ Rerolled: ${fresh.map((w) => `<@${w}>`).join(", ")}`);
            }
        },
    },
];

export default {
    name: "giveaways",
    async init(client, ctx) {
        await migrate();
        setInterval(() => tick(ctx).catch((e) => log.error("giveaway tick", e)), 15_000);
        await tick(ctx);
    },
    buttons,
    commands,
};
