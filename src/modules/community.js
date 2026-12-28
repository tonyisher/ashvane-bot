// Community extras:
//  • /1v1: ping the 1v1 role, max 5 a day and 1 hour apart (raw @1v1 pings over the limit are deleted)
//  • Right-click a message → Apps → Hall of Fame / Hall of Shame (Moderator+)
//  • Changelog: posts data/changelog.json once per new version
import { ApplicationCommandType, AttachmentBuilder, ContextMenuCommandBuilder, SlashCommandBuilder, MessageFlags } from "discord.js";
import fs from "node:fs";
import { COLORS } from "../lib/context.js";
import { getSetting, q, setSetting } from "../lib/db.js";
import { log } from "../lib/logger.js";

const PING_MAX = 5;
const PING_GAP = 3600e3;
const DAY = 86400e3;

async function migrate() {
    await q(
        "CREATE TABLE IF NOT EXISTS role_pings (id SERIAL PRIMARY KEY, user_id TEXT NOT NULL, role_key TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())",
    );
    await q(
        "CREATE TABLE IF NOT EXISTS hall_posts (message_id TEXT NOT NULL, hall TEXT NOT NULL, post_id TEXT, by_id TEXT, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (message_id, hall))",
    );
}

/** null if allowed, otherwise when the next ping is allowed (ms). */
async function pingBlockedUntil(userId) {
    const rows = (
        await q(
            "SELECT created_at FROM role_pings WHERE user_id=$1 AND role_key='p1v1' AND created_at > now() - interval '1 day' ORDER BY created_at",
            [userId],
        )
    ).rows.map((r) => new Date(r.created_at).getTime());
    const now = Date.now();
    const last = rows.at(-1);
    if (last && now - last < PING_GAP) return last + PING_GAP;
    if (rows.length >= PING_MAX) return rows[0] + DAY;
    return null;
}
const left = async (userId) =>
    PING_MAX -
    Number(
        (
            await q(
                "SELECT COUNT(*) c FROM role_pings WHERE user_id=$1 AND role_key='p1v1' AND created_at > now() - interval '1 day'",
                [userId],
            )
        ).rows[0].c,
    );

async function onMessage(msg, ctx) {
    if (!msg.guild || msg.author.bot || msg.channelId !== ctx.channels.request1v1 || !msg.member) return;
    const role = ctx.role("p1v1");
    if (!role || !msg.mentions.roles.has(role)) return;
    if (ctx.isStaff(msg.member)) return;
    const until = await pingBlockedUntil(msg.author.id);
    if (until) {
        await msg.delete().catch(() => {});
        const w = await msg.channel
            .send({
                content: `${msg.author} you can ping <@&${role}> again <t:${Math.floor(until / 1000)}:R> (max ${PING_MAX} a day, 1 hour apart). Tip: use \`/1v1\`.`,
                allowedMentions: { users: [msg.author.id] },
            })
            .catch(() => null);
        setTimeout(() => w?.delete().catch(() => {}), 12_000);
        return;
    }
    await q("INSERT INTO role_pings (user_id, role_key) VALUES ($1,'p1v1')", [msg.author.id]);
}

async function hall(i, ctx, which) {
    if (ctx.staffLevel(i.member) < 2 && !ctx.isBypassed(i.member))
        return i.reply({ content: "Moderators and above only.", flags: MessageFlags.Ephemeral });
    const key = which === "fame" ? "halloffame" : "hallofshame";
    const ch = ctx.channel(key);
    if (!ch) return i.reply({ content: "That hall channel is missing.", flags: MessageFlags.Ephemeral });
    const m = i.targetMessage;
    if ((await q("SELECT 1 FROM hall_posts WHERE message_id=$1 AND hall=$2", [m.id, which])).rowCount)
        return i.reply({ content: "That message is already in there.", flags: MessageFlags.Ephemeral });
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const images = [...m.attachments.values()].filter((a) => /^image\//.test(a.contentType || "")).slice(0, 4);
    const files = [];
    for (const [n, a] of images.entries()) {
        const buf = await fetch(a.url)
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .catch(() => null);
        if (buf)
            files.push(
                new AttachmentBuilder(Buffer.from(buf), {
                    name: `shot-${n}.${(a.name.split(".").pop() || "png").toLowerCase()}`,
                }),
            );
    }
    const e = ctx
        .embed(which === "fame" ? 0xf5c542 : 0x8b0000)
        .setAuthor({ name: m.member?.displayName || m.author.username, iconURL: m.author.displayAvatarURL() })
        .setTitle(which === "fame" ? "🌟 Hall of Fame" : "🤡 Hall of Shame")
        .setDescription(
            [
                m.content ? m.content.slice(0, 3500) : null,
                `\n[Jump to message](${m.url}) · <#${m.channelId}> · <t:${Math.floor(m.createdTimestamp / 1000)}:f>`,
            ]
                .filter(Boolean)
                .join("\n"),
        )
        .setFooter({ text: `Added by ${i.user.username}` });
    if (files[0]) e.setImage(`attachment://${files[0].name}`);
    const post = await ch.send({ content: `${m.author}`, embeds: [e], files, allowedMentions: { parse: [] } });
    await q("INSERT INTO hall_posts (message_id, hall, post_id, by_id) VALUES ($1,$2,$3,$4)", [
        m.id,
        which,
        post.id,
        i.user.id,
    ]);
    return i.editReply(`✅ Added to ${ch}: ${post.url}`);
}

/** Posts data/changelog.json when its version hasn't been posted yet. {#key} = channel link, :name: = server emoji. */
export async function postChangelog(ctx) {
    const file = "data/changelog.json";
    if (!fs.existsSync(file)) return;
    const cl = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!cl.version || (await getSetting("changelog:last")) === cl.version) return;
    const fill = (t) =>
        t
            .replace(/\{#([\w:]+)\}/g, (s, k) => (ctx.channels[k] ? `<#${ctx.channels[k]}>` : `#${k}`))
            .replace(/:([a-z0-9_]+):/g, (s, n) => {
                const e = ctx.guild.emojis.cache.find((x) => x.name === n);
                return e ? e.toString() : s;
            });
    for (const [part, channelKey] of [
        ["member", "changelog"],
        ["staff", "staffchangelog"],
    ]) {
        const c = cl[part];
        if (!c) continue;
        await ctx.send(channelKey, {
            embeds: [
                ctx
                    .embed(Number.parseInt(String(c.color || "22e4ff").replace("#", ""), 16))
                    .setTitle(c.title)
                    .setDescription(fill(c.lines.join("\n")).slice(0, 4096)),
            ],
            allowedMentions: { parse: [] },
        });
    }
    await setSetting("changelog:last", cl.version);
    log.info(`Posted changelog ${cl.version}`);
}

const commands = [
    {
        data: new SlashCommandBuilder()
            .setName("1v1")
            .setDescription("Ping the 1v1 role to find an opponent (5 a day, 1 hour apart)")
            .addStringOption((o) => o.setName("mode").setDescription("Game mode").setRequired(true).setMaxLength(40))
            .addStringOption((o) =>
                o
                    .setName("region")
                    .setDescription("Your region")
                    .addChoices(
                        { name: "Europe", value: "EU" },
                        { name: "North America", value: "NA" },
                        { name: "Asia", value: "AS" },
                    ),
            )
            .addStringOption((o) =>
                o.setName("note").setDescription("Anything else (server, rules, IGN)").setMaxLength(200),
            ),
        async run(i, ctx) {
            const role = ctx.role("p1v1");
            const ch = ctx.channel("request1v1");
            if (!role || !ch) return i.reply({ content: "The 1v1 role or channel is missing.", flags: MessageFlags.Ephemeral });
            const staff = ctx.isStaff(i.member);
            const until = staff ? null : await pingBlockedUntil(i.user.id);
            if (until)
                return i.reply({
                    content: `⏳ You can ping 1v1 again <t:${Math.floor(until / 1000)}:R>. Max ${PING_MAX} a day, 1 hour apart.`,
                    flags: MessageFlags.Ephemeral,
                });
            await q("INSERT INTO role_pings (user_id, role_key) VALUES ($1,'p1v1')", [i.user.id]);
            const mode = i.options.getString("mode");
            const region = i.options.getString("region");
            const note = i.options.getString("note");
            await ch.send({
                content: `<@&${role}>`,
                allowedMentions: { roles: [role] },
                embeds: [
                    ctx
                        .embed(COLORS.red)
                        .setAuthor({ name: `${i.member.displayName} wants a 1v1!`, iconURL: i.user.displayAvatarURL() })
                        .setDescription(
                            [
                                `**Mode:** ${mode}`,
                                region ? `**Region:** ${region}` : null,
                                note ? `**Note:** ${note}` : null,
                                `\nDM or reply to ${i.user} to play.`,
                            ]
                                .filter(Boolean)
                                .join("\n"),
                        ),
                ],
            });
            return i.reply({
                content: `✅ Pinged in ${ch}.${staff ? "" : ` You have **${await left(i.user.id)}** pings left today.`}`,
                flags: MessageFlags.Ephemeral,
            });
        },
    },
    {
        data: new ContextMenuCommandBuilder().setName("Add to Hall of Fame").setType(ApplicationCommandType.Message),
        run: (i, ctx) => hall(i, ctx, "fame"),
    },
    {
        data: new ContextMenuCommandBuilder().setName("Add to Hall of Shame").setType(ApplicationCommandType.Message),
        run: (i, ctx) => hall(i, ctx, "shame"),
    },
];

export default {
    name: "community",
    async init(client, ctx) {
        await migrate();
        await postChangelog(ctx).catch((e) => log.error("changelog", e));
    },
    events: { messageCreate: (m, ctx) => onMessage(m, ctx).catch((e) => log.error("1v1 ping", e)) },
    commands,
};
