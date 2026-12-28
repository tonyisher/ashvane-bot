// Tickets (modelled on tickets.bot): dropdown panel, forms, claim / force-claim, close / close with reason,
// close requests, inactivity auto-close, booster priority (!), partnership flow, transcripts, ratings.
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    ModalBuilder,
    PermissionFlagsBits as P,
    SlashCommandBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags,
} from "discord.js";
import { BOT_NAME, COMMUNITY_NAME } from "../config/brand.js";
import { INVITE, OUR_AD, SERVER_LINK } from "../config/content.js";
import { TRANSCRIPTS_URL } from "../config/env.js";
import { GAME_MODES } from "../config/roles.js";
import {
    CLOSE_REQUEST_DEFAULT_H,
    INACTIVITY_CLOSE_H,
    INACTIVITY_WARN_H,
    PARTNER_MIN_MEMBERS,
    STAFF_FULL,
    TICKET_TYPES,
} from "../config/tickets.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { ensurePanel } from "../lib/panels.js";
import { createTranscript, migrateTranscripts, purgeExpiredTranscripts } from "../lib/transcripts.js";

const HOUR = 3600_000;
const pad = (n) => String(n).padStart(4, "0");

async function migrate() {
    await migrateTranscripts();
    await q(`CREATE TABLE IF NOT EXISTS tickets (
    id SERIAL PRIMARY KEY, channel_id TEXT, opener_id TEXT NOT NULL, type TEXT NOT NULL, mode TEXT,
    status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, booster BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT now(), last_activity TIMESTAMPTZ DEFAULT now(), warned_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ, closed_by TEXT, close_reason TEXT, transcript_token TEXT, rating INT,
    data JSONB NOT NULL DEFAULT '{}')`);
}
export const getByChannel = async (id) =>
    (await q("SELECT * FROM tickets WHERE channel_id=$1 AND status='open'", [id])).rows[0];
const setData = (id, patch) =>
    q("UPDATE tickets SET data = data || $2::jsonb WHERE id=$1", [id, JSON.stringify(patch)]);

// ---------------------------------------------------------------- helpers
function accessRoles(ctx, t) {
    const cfg = TICKET_TYPES[t.type];
    const keys = [...cfg.access];
    if (cfg.modeAccess && t.mode) keys.push(`tester:${t.mode}`);
    return keys.map((k) => ctx.role(k)).filter(Boolean);
}
export function canHandle(ctx, member, t) {
    if (
        ctx.isBypassed(member) ||
        STAFF_FULL.some((k) => ctx.has(member, k)) ||
        ctx.has(member, "owner") ||
        ctx.has(member, "coowner")
    )
        return true;
    return accessRoles(ctx, t).some((id) => member.roles.cache.has(id));
}
const isFull = (ctx, m) => ctx.isBypassed(m) || ["owner", "coowner", ...STAFF_FULL].some((k) => ctx.has(m, k));
function channelName(t, claimerName) {
    const base = claimerName ? `claimed-${claimerName}` : `ticket-${pad(t.id)}`;
    return (
        (t.booster ? "!" : "") +
        base
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "")
            .slice(0, 90)
    );
}
const category = (ctx, label) =>
    ctx.guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.includes(label));
const b = (id, label, emoji, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(style);
const controls = (t) => {
    const row = new ActionRowBuilder().addComponents(
        b("tk:claim", "Claim", "🙋", ButtonStyle.Success),
        b("tk:close", "Close", "🔒", ButtonStyle.Danger),
        b("tk:closereason", "Close with Reason", "📝", ButtonStyle.Danger),
    );
    if (t.type === "tiertest")
        row.addComponents(
            b("tk:schedule", "Schedule", "🗓️", ButtonStyle.Primary),
            b("tt:result", "Give Result", "🏆", ButtonStyle.Primary),
        );
    return [row];
};

// ---------------------------------------------------------------- panel
function panel(ctx) {
    const lines = Object.values(TICKET_TYPES).map((c) => `${c.emoji} **${c.label}**: ${c.description}`);
    return {
        embeds: [
            ctx
                .embed(COLORS.brand)
                .setTitle(`🎫 ${COMMUNITY_NAME} Support`)
                .setDescription(
                    [
                        "Need help? Pick a ticket type from the menu below and a private channel will be made for you and the right staff.",
                        "",
                        ...lines,
                        "",
                        "💎 **Boosters** get priority: their tickets are marked with **!** and handled first.",
                        "-# Please don't open tickets for no reason. Tickets close automatically after 24 hours of no activity (with a warning first).",
                    ].join("\n"),
                ),
        ],
        components: [
            new ActionRowBuilder().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId("tk:open")
                    .setPlaceholder("🎫 Choose a ticket type…")
                    .addOptions(
                        Object.entries(TICKET_TYPES).map(([v, c]) => ({
                            value: v,
                            label: c.label,
                            emoji: c.emoji,
                            description: c.description,
                        })),
                    ),
            ),
        ],
    };
}

// ---------------------------------------------------------------- opening
function formModal(type, mode) {
    const cfg = TICKET_TYPES[type];
    const m = new ModalBuilder()
        .setCustomId(`tkf:${type}${mode ? ":" + mode : ""}`)
        .setTitle(`${cfg.label}${mode ? ` · ${mode}` : ""}`.slice(0, 45));
    for (const qn of cfg.questions.slice(0, 5)) {
        m.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId(qn.id)
                    .setLabel(qn.label)
                    .setStyle(qn.style === "paragraph" ? TextInputStyle.Paragraph : TextInputStyle.Short)
                    .setMaxLength(qn.max)
                    .setRequired(qn.required !== false),
            ),
        );
    }
    return m;
}

async function precheck(i, ctx, type, mode) {
    const open = (
        await q("SELECT channel_id FROM tickets WHERE opener_id=$1 AND type=$2 AND status='open'", [i.user.id, type])
    ).rows[0];
    if (open) {
        await i.reply({
            content: `You already have an open ${TICKET_TYPES[type].label} ticket: <#${open.channel_id}>`,
            flags: MessageFlags.Ephemeral,
        });
        return false;
    }
    if (type === "tiertest") {
        const last = (
            await q(
                "SELECT closed_at FROM tickets WHERE opener_id=$1 AND type='tiertest' AND mode=$2 AND status='closed' AND (data->>'tested')='true' ORDER BY closed_at DESC LIMIT 1",
                [i.user.id, mode],
            )
        ).rows[0];
        if (last && Date.now() - new Date(last.closed_at) < 24 * HOUR) {
            await i.reply({
                content: `⏳ You can retest **${mode}** <t:${Math.floor((new Date(last.closed_at).getTime() + 24 * HOUR) / 1000)}:R>.`,
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }
    }
    return true;
}

async function createTicket(i, ctx, type, answers = {}, mode = null) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const cfg = TICKET_TYPES[type];
    const booster = !!i.member.premiumSince;
    const row = (
        await q("INSERT INTO tickets (opener_id, type, mode, booster, data) VALUES ($1,$2,$3,$4,$5) RETURNING *", [
            i.user.id,
            type,
            mode,
            booster,
            JSON.stringify({ answers }),
        ])
    ).rows[0];
    const t = row;
    const access = accessRoles(ctx, t);
    const perms = [
        { id: ctx.guild.id, deny: [P.ViewChannel] },
        {
            id: ctx.client.user.id,
            allow: [
                P.ViewChannel,
                P.SendMessages,
                P.ManageChannels,
                P.ManageMessages,
                P.ReadMessageHistory,
                P.EmbedLinks,
                P.AttachFiles,
                P.MentionEveryone,
            ],
        },
        { id: i.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks] },
        ...access.map((id) => ({
            id,
            allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks],
        })),
    ];
    const parent = category(ctx, "OPEN TICKETS");
    const ch = await ctx.guild.channels.create({
        name: channelName(t),
        type: ChannelType.GuildText,
        parent,
        permissionOverwrites: perms,
        topic: `${cfg.emoji} ${cfg.label}${mode ? ` (${mode})` : ""} · Ticket #${pad(t.id)} · opened by ${i.user.username}`,
        reason: `Ticket #${t.id} for ${i.user.username}`,
    });
    if (booster) await ch.setPosition(0).catch(() => {});
    await q("UPDATE tickets SET channel_id=$2 WHERE id=$1", [t.id, ch.id]);
    t.channel_id = ch.id;

    const alert = ctx.role(cfg.alert);
    const modeTester = type === "tiertest" && mode ? ctx.role(`tester:${mode}`) : null;
    const rolePings = [alert, modeTester].filter(Boolean);
    const welcome = ctx
        .embed(COLORS.brand)
        .setTitle(`${cfg.emoji} ${cfg.label}${mode ? ` · ${mode}` : ""} · Ticket #${pad(t.id)}`)
        .setDescription(
            [
                `Hey ${i.user}, thanks for opening a ticket! ${booster ? "💎 **Booster priority ticket.**" : ""}`,
                type === "tiertest"
                    ? `A ${modeTester ? `<@&${modeTester}>` : "tier tester"} will claim this ticket and arrange a time with you. Use **🗓️ Schedule** once you agree on a time.`
                    : "A staff member will be with you shortly. Please explain everything in the meantime.",
                "",
                "-# 🔒 Close it any time with the button below. Inactive tickets close after 24h (with a warning first).",
            ].join("\n"),
        );
    const embeds = [welcome];
    const qs = cfg.questions.filter((qn) => answers[qn.id]);
    if (qs.length)
        embeds.push(
            ctx
                .embed(COLORS.purple)
                .setTitle("📋 Form answers")
                .addFields(qs.map((qn) => ({ name: qn.label, value: answers[qn.id].slice(0, 1024) })))
                .setTimestamp(null)
                .setFooter(null),
        );
    await ch.send({
        content: `${i.user}${rolePings.map((id) => ` <@&${id}>`).join("")}`,
        embeds,
        components: type === "partnership" ? [] : controls(t),
        allowedMentions: { users: [i.user.id], roles: rolePings },
    });

    await ctx.send("log:tickets", {
        embeds: [
            ctx
                .embed(COLORS.green)
                .setTitle("🎫 Ticket opened")
                .addFields(
                    { name: "Ticket", value: `${ch} · #${pad(t.id)}`, inline: true },
                    { name: "Type", value: `${cfg.label}${mode ? ` (${mode})` : ""}`, inline: true },
                    { name: "Opened by", value: `${i.user} · ${i.user.id}`, inline: true },
                    { name: "Booster", value: booster ? "Yes" : "No", inline: true },
                ),
        ],
    });
    await i.editReply({ content: `✅ Your ticket is ready: ${ch}` });
    if (type === "partnership") partnershipFlow(ch, t, i.member, ctx).catch((e) => log.error("partnership flow", e));
}

// ---------------------------------------------------------------- partnership flow
async function ask(ch, userId, prompt, ctx, check, timeoutMin = 30) {
    for (;;) {
        const p = await ch.send({
            content: `<@${userId}>`,
            embeds: [ctx.embed(COLORS.green).setDescription(prompt).setTimestamp(null).setFooter(null)],
            allowedMentions: { users: [userId] },
        });
        const got = await ch
            .awaitMessages({ filter: (m) => m.author.id === userId, max: 1, time: timeoutMin * 60_000 })
            .catch(() => null);
        const m = got?.first();
        if (!m) return null;
        const res = await check(m);
        await p.delete().catch(() => {});
        await m.delete().catch(() => {});
        if (res.ok) return res.value;
        prompt = res.retry;
    }
}

async function partnershipFlow(ch, t, member, ctx) {
    const yes = await ask(
        ch,
        member.id,
        `🤝 **Partnership application**\n\nDo you have a **permanent** invite link for your server?\nReply with **yes** or **no**.`,
        ctx,
        async (m) => {
            const a = m.content.trim().toLowerCase();
            if (["yes", "y", "yeah", "yep"].includes(a)) return { ok: true, value: true };
            if (["no", "n", "nope"].includes(a)) return { ok: true, value: false };
            return {
                ok: false,
                retry: "Please reply with just **yes** or **no**. Do you have a **permanent** invite link for your server?",
            };
        },
    );
    if (yes === null) return;
    if (!yes) {
        await ch.send({
            embeds: [
                ctx
                    .embed(COLORS.orange)
                    .setDescription(
                        "You need a **permanent** invite link (set to **Never expire**) to partner with us.\n\nCreate one in your server (Invite People → Edit invite link → Expire after: **Never**), then reply **yes** here.",
                    ),
            ],
        });
        return partnershipFlow(ch, t, member, ctx);
    }
    const inv = await ask(
        ch,
        member.id,
        "🔗 Please paste your server's **permanent invite link**.\n**Only paste the link. Nothing else.**",
        ctx,
        async (m) => {
            const code = m.content.trim().match(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/([a-zA-Z0-9-]+)/)?.[1];
            if (!code)
                return {
                    ok: false,
                    retry: "❌ That isn't an invite link. **Only paste the link**, like `https://discord.gg/yourserver`.",
                };
            const invite = await ctx.client.fetchInvite(code, { withCounts: true }).catch(() => null);
            if (!invite?.guild)
                return { ok: false, retry: "❌ That invite doesn't work. Paste a **valid permanent** invite link." };
            if (invite.maxAge && invite.maxAge !== 0)
                return {
                    ok: false,
                    retry: "❌ That invite expires. Make one set to **Never expire** and paste it here.",
                };
            return { ok: true, value: invite };
        },
    );
    if (!inv) return;
    const members = inv.memberCount ?? inv.approximateMemberCount ?? 0;
    const meets = members >= PARTNER_MIN_MEMBERS;
    await setData(t.id, { partner: { invite: inv.url, guildId: inv.guild.id, name: inv.guild.name, members } });
    const pm = ctx.role("partnermgr");
    const e = ctx
        .embed(meets ? COLORS.green : COLORS.orange)
        .setTitle("🤝 Partnership request")
        .setThumbnail(inv.guild.iconURL({ size: 256 }))
        .addFields(
            { name: "Server", value: `**${inv.guild.name}**`, inline: true },
            {
                name: "Members",
                value: `${members} ${meets ? "✅" : `❌ (needs ${PARTNER_MIN_MEMBERS}+)`}`,
                inline: true,
            },
            { name: "Invite", value: inv.url, inline: false },
            { name: "Applicant", value: `${member} · ${member.id}` },
        )
        .setDescription("Staff: review the server, then **Claim** to become their representative.");
    await ch.send({
        content: pm ? `<@&${pm}>` : null,
        embeds: [e],
        allowedMentions: { roles: pm ? [pm] : [] },
        components: [
            new ActionRowBuilder().addComponents(
                b("tk:claim", "Claim", "🙋", ButtonStyle.Success),
                b("pt:ourad", "Our Ad", "📋", ButtonStyle.Primary),
                b("pt:accept", "Accept as Partner", "🤝", ButtonStyle.Success),
                b("pt:deny", "Deny", "✖️", ButtonStyle.Danger),
            ),
            new ActionRowBuilder().addComponents(
                b("tk:close", "Close", "🔒", ButtonStyle.Danger),
                b("tk:closereason", "Close with Reason", "📝", ButtonStyle.Danger),
            ),
        ],
    });
}

async function partnerAccept(i, ctx, t) {
    if (!canHandle(ctx, i.member, t))
        return i.reply({ content: "Only partnership staff can do that.", flags: MessageFlags.Ephemeral });
    if (t.data.accepted) return i.reply({ content: "Already accepted.", flags: MessageFlags.Ephemeral });
    await i.deferUpdate();
    const ch = i.channel;
    const applicant = await ctx.guild.members.fetch(t.opener_id).catch(() => null);
    const msg = await ch.send({
        content: applicant ? `${applicant}` : null,
        embeds: [
            ctx
                .embed(COLORS.green)
                .setTitle("🎉 Partnership accepted")
                .setDescription(
                    `You have been **accepted as a partner** and given the ${ctx.role("partner") ? `<@&${ctx.role("partner")}>` : "Partner"} role.\nYour ad will be posted shortly. Thank you for partnering with ${SERVER_LINK}!`,
                ),
        ],
    });
    if (applicant && ctx.role("partner"))
        await applicant.roles.add(ctx.role("partner"), "Accepted as partner").catch(() => {});
    // transcript ends here (posting steps are left out)
    const tr = await createTranscript(ch, {
        ticketId: t.id,
        title: `Partnership #${pad(t.id)}`,
        untilId: msg.id,
        meta: { type: "Partnership", opener: t.opener_id, invite: INVITE },
    });
    await q("UPDATE tickets SET transcript_token=$2 WHERE id=$1", [t.id, tr.token]);
    await setData(t.id, { accepted: true, acceptedBy: i.user.id });
    if (applicant) {
        const link = tr?.url
            ? [
                  new ActionRowBuilder().addComponents(
                      new ButtonBuilder()
                          .setStyle(ButtonStyle.Link)
                          .setLabel("View transcript")
                          .setEmoji("📄")
                          .setURL(tr.url),
                  ),
              ]
            : [];
        await applicant
            .send({
                embeds: [
                    ctx
                        .embed(COLORS.green)
                        .setTitle("🤝 Partnership accepted")
                        .setDescription(
                            `Your partnership ticket in ${SERVER_LINK} is complete.${link.length ? " Click below to view the transcript." : ""}`,
                        ),
                ],
                components: link,
            })
            .catch(() => {});
        await ch.permissionOverwrites.delete(applicant.id, "Partnership accepted").catch(() => {});
    }
    const rep = t.claimed_by ? `<@${t.claimed_by}>` : `${i.user}`;
    await ch.send({
        embeds: [
            ctx
                .embed(COLORS.purple)
                .setTitle("📥 Post their ad")
                .setDescription(
                    `${rep}, **paste their advertisement** as a message in this channel and I'll post it in ${ctx.channel("partnerships") ?? "#partnerships"}.\n\nType **mp** if you'd rather post it manually.`,
                ),
        ],
    });
    const got = await ch
        .awaitMessages({ filter: (m) => !m.author.bot && canHandle(ctx, m.member, t), max: 1, time: 60 * 60_000 })
        .catch(() => null);
    const adMsg = got?.first();
    if (!adMsg) return ch.send("⏳ No ad received within an hour. Post it manually, then close this ticket.");
    if (adMsg.content.trim().toLowerCase() === "mp") {
        await ch.send({
            embeds: [
                ctx
                    .embed(COLORS.green)
                    .setDescription("✅ Marked as **manual post**. Close the ticket when you're done."),
            ],
            components: [new ActionRowBuilder().addComponents(b("tk:close", "Close", "🔒", ButtonStyle.Danger))],
        });
        return;
    }
    const posted = await ctx.send("partnerships", {
        content: `${adMsg.content}\n\n**Representative:** <@${t.opener_id}>`.slice(0, 2000),
        allowedMentions: { parse: [] },
    });
    await ch.send({
        embeds: [
            ctx
                .embed(COLORS.green)
                .setTitle("✅ Partnership has been posted")
                .setDescription(
                    posted
                        ? `[View the post](${posted.url}). Review it, then close the ticket.`
                        : "Posting failed. Please post it manually.",
                ),
        ],
        components: [new ActionRowBuilder().addComponents(b("tk:close", "Close", "🔒", ButtonStyle.Danger))],
    });
}

// ---------------------------------------------------------------- claim / close
async function claim(i, ctx, t, { force = false } = {}) {
    if (!canHandle(ctx, i.member, t)) return i.reply({ content: "You can't claim this ticket.", flags: MessageFlags.Ephemeral });
    if (t.claimed_by === i.user.id) return i.reply({ content: "You already claimed this ticket.", flags: MessageFlags.Ephemeral });
    if (t.claimed_by && !(force || isFull(ctx, i.member)))
        return i.reply({ content: `Already claimed by <@${t.claimed_by}>.`, flags: MessageFlags.Ephemeral });
    const forced = !!t.claimed_by;
    const ch = i.channel;
    for (const id of accessRoles(ctx, t))
        await ch.permissionOverwrites.edit(id, { SendMessages: false, ViewChannel: true });
    if (t.claimed_by) await ch.permissionOverwrites.delete(t.claimed_by).catch(() => {});
    await ch.permissionOverwrites.edit(i.user.id, {
        ViewChannel: true,
        SendMessages: true,
        AttachFiles: true,
        EmbedLinks: true,
        ReadMessageHistory: true,
    });
    await q("UPDATE tickets SET claimed_by=$2 WHERE id=$1", [t.id, i.user.id]);
    ch.setName(channelName(t, i.user.username)).catch(() => {}); // rate limited by Discord: 2 renames / 10 min
    const text =
        t.type === "partnership"
            ? `🙋 ${i.user} claimed this ticket and is now your **representative**.\n<@${t.opener_id}>, please **post your advertisement here**.`
            : `🙋 ${i.user} ${forced ? "**force-claimed**" : "claimed"} this ticket and will help you.`;
    await i.reply({
        embeds: [ctx.embed(COLORS.green).setDescription(text)],
        allowedMentions: { users: [t.opener_id] },
    });
    await ctx.send("log:tickets", {
        embeds: [
            ctx
                .embed(COLORS.blue)
                .setTitle(forced ? "🙋 Ticket force-claimed" : "🙋 Ticket claimed")
                .setDescription(`${ch} · #${pad(t.id)} by ${i.user}`),
        ],
    });
}

async function unclaim(i, ctx, t) {
    if (t.claimed_by !== i.user.id && !isFull(ctx, i.member))
        return i.reply({ content: "Only the claimer or an admin can unclaim.", flags: MessageFlags.Ephemeral });
    for (const id of accessRoles(ctx, t)) await i.channel.permissionOverwrites.edit(id, { SendMessages: true });
    await q("UPDATE tickets SET claimed_by=NULL WHERE id=$1", [t.id]);
    i.channel.setName(channelName(t)).catch(() => {});
    return i.reply({
        embeds: [
            ctx
                .embed(COLORS.orange)
                .setDescription(`↩️ ${i.user} unclaimed this ticket. Any staff member can pick it up.`),
        ],
    });
}

export async function closeTicket(ctx, t, closer, reason = null) {
    const ch = ctx.guild.channels.cache.get(t.channel_id);
    await q("UPDATE tickets SET status='closed', closed_at=now(), closed_by=$2, close_reason=$3 WHERE id=$1", [
        t.id,
        closer?.id ?? null,
        reason,
    ]);
    const cfg = TICKET_TYPES[t.type];
    let tr = t.transcript_token
        ? { url: TRANSCRIPTS_URL ? `${TRANSCRIPTS_URL}/transcript/${t.transcript_token}` : null, humanCount: 1 }
        : null;
    if (!tr && ch) {
        tr = await createTranscript(ch, {
            ticketId: t.id,
            title: `${cfg.label} #${pad(t.id)}`,
            meta: {
                type: cfg.label,
                mode: t.mode,
                opener: t.opener_id,
                claimedBy: t.claimed_by,
                closedBy: closer?.id,
                reason,
                invite: INVITE,
            },
        });
        if (tr.humanCount === 0) {
            await q("DELETE FROM transcripts WHERE token=$1", [tr.token]);
            tr = null;
        } // nothing was said: no transcript
        else await q("UPDATE tickets SET transcript_token=$2 WHERE id=$1", [t.id, tr.token]);
    }
    const linkRow = tr?.url
        ? [
              new ActionRowBuilder().addComponents(
                  new ButtonBuilder()
                      .setStyle(ButtonStyle.Link)
                      .setLabel("View transcript")
                      .setEmoji("📄")
                      .setURL(tr.url),
              ),
          ]
        : [];
    await ctx.send("log:tickets", {
        embeds: [
            ctx
                .embed(COLORS.red)
                .setTitle("🔒 Ticket closed")
                .addFields(
                    {
                        name: "Ticket",
                        value: `#${pad(t.id)} · ${cfg.label}${t.mode ? ` (${t.mode})` : ""}`,
                        inline: true,
                    },
                    { name: "Opened by", value: `<@${t.opener_id}>`, inline: true },
                    { name: "Claimed by", value: t.claimed_by ? `<@${t.claimed_by}>` : "Nobody", inline: true },
                    { name: "Closed by", value: closer ? `${closer}` : `${BOT_NAME} (automatic)`, inline: true },
                    { name: "Reason", value: reason || "No reason given" },
                    { name: "Transcript", value: tr ? "Saved (kept 90 days)" : "None (no messages were sent)" },
                ),
        ],
        components: linkRow,
    });
    const opener = await ctx.client.users.fetch(t.opener_id).catch(() => null);
    if (opener && !t.data?.accepted) {
        const rating = new ActionRowBuilder().addComponents(
            [1, 2, 3, 4, 5].map((n) =>
                new ButtonBuilder()
                    .setCustomId(`rate:${t.id}:${n}`)
                    .setLabel("⭐".repeat(n))
                    .setStyle(ButtonStyle.Secondary),
            ),
        );
        await opener
            .send({
                embeds: [
                    ctx
                        .embed(COLORS.brand)
                        .setTitle("🔒 Ticket closed")
                        .setDescription(
                            `Your ticket **#${pad(t.id)}** in ${SERVER_LINK} has been closed.${reason ? `\n**Reason:** ${reason}` : ""}${tr?.url ? "\n\nClick the button below to view your transcript." : ""}\n\nHow did we do? Rate your support:`,
                        ),
                ],
                components: [...linkRow, rating],
            })
            .catch(() => {});
    }
    if (ch) {
        await ch
            .send({
                embeds: [
                    ctx
                        .embed(COLORS.red)
                        .setDescription(
                            `🔒 Ticket closed${closer ? ` by ${closer}` : ""}. This channel will be deleted in 5 seconds.`,
                        ),
                ],
            })
            .catch(() => {});
        setTimeout(() => ch.delete(`Ticket #${t.id} closed`).catch(() => {}), 5000);
    }
}

// ---------------------------------------------------------------- jobs
async function tick(ctx) {
    // inactivity: warn after 24h, close 24h after the warning
    const stale = await q(
        `SELECT * FROM tickets WHERE status='open' AND warned_at IS NULL AND last_activity < now() - interval '${INACTIVITY_WARN_H} hours'`,
    );
    for (const t of stale.rows) {
        const ch = ctx.guild.channels.cache.get(t.channel_id);
        if (!ch) {
            await q("UPDATE tickets SET status='closed', closed_at=now(), close_reason='Channel deleted' WHERE id=$1", [
                t.id,
            ]);
            continue;
        }
        await ch.send({
            content: `<@${t.opener_id}>`,
            embeds: [
                ctx
                    .embed(COLORS.orange)
                    .setTitle("⏰ No activity")
                    .setDescription(
                        `There's been no activity in this ticket for 24 hours.\n**This ticket will be closed <t:${Math.floor((Date.now() + INACTIVITY_CLOSE_H * HOUR) / 1000)}:R> if no message is sent.**`,
                    ),
            ],
        });
        await q("UPDATE tickets SET warned_at=now() WHERE id=$1", [t.id]);
    }
    const due = await q(
        `SELECT * FROM tickets WHERE status='open' AND warned_at IS NOT NULL AND warned_at < now() - interval '${INACTIVITY_CLOSE_H} hours' AND last_activity <= warned_at`,
    );
    for (const t of due.rows)
        await closeTicket(ctx, t, null, "Closed automatically after 48 hours of no activity").catch((e) =>
            log.error("autoclose", e),
        );
    // close requests that weren't answered
    const crs = await q(
        `SELECT * FROM tickets WHERE status='open' AND data ? 'closeRequest' AND (data->'closeRequest'->>'due')::bigint < $1`,
        [Date.now()],
    );
    for (const t of crs.rows)
        await closeTicket(ctx, t, null, t.data.closeRequest.reason || "Close request was not answered").catch((e) =>
            log.error("cr close", e),
        );
    await purgeExpiredTranscripts();
}

// ---------------------------------------------------------------- messages in tickets
async function onMessage(msg, ctx) {
    if (!msg.guild || msg.author.bot) return;
    const t = await getByChannel(msg.channelId);
    if (!t) return;
    await q("UPDATE tickets SET last_activity=now(), warned_at=NULL WHERE id=$1", [t.id]);
    // only the claimer (and admins+) may ping people in tickets
    const pings =
        msg.mentions.users.filter((u) => u.id !== msg.author.id && !(msg.mentions.repliedUser?.id === u.id)).size +
        msg.mentions.roles.size;
    if (pings && msg.author.id !== t.claimed_by && !isFull(ctx, msg.member)) {
        await msg.delete().catch(() => {});
        await msg.channel
            .send({
                content: `${msg.author}, only the staff member who claimed this ticket can ping people here. Send your message again without the ping.`,
            })
            .then((m) => setTimeout(() => m.delete().catch(() => {}), 8000))
            .catch(() => {});
    }
}

// ---------------------------------------------------------------- interactions
async function ticketFrom(i) {
    const t = await getByChannel(i.channelId);
    if (!t) await i.reply({ content: "This isn't an open ticket.", flags: MessageFlags.Ephemeral });
    return t;
}
const reasonModal = (id, title) =>
    new ModalBuilder()
        .setCustomId(id)
        .setTitle(title)
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("reason")
                    .setLabel("Reason")
                    .setStyle(TextInputStyle.Paragraph)
                    .setMaxLength(500)
                    .setRequired(true),
            ),
        );

const selects = {
    async tk(i, ctx, action) {
        if (action === "open") {
            const type = i.values[0];
            i.message.edit(panel(ctx)).catch(() => {}); // reset the dropdown (not awaited: the modal must open within 3s)
            if (type === "tiertest") {
                return i.reply({
                    flags: MessageFlags.Ephemeral,
                    content: "⚔️ Which game mode do you want to be tested in?",
                    components: [
                        new ActionRowBuilder().addComponents(
                            new StringSelectMenuBuilder()
                                .setCustomId("tk:mode")
                                .setPlaceholder("Choose a game mode")
                                .addOptions(GAME_MODES.map((m) => ({ value: m, label: m }))),
                        ),
                    ],
                });
            }
            if (!(await precheck(i, ctx, type))) return;
            if (!TICKET_TYPES[type].questions.length) return createTicket(i, ctx, type);
            return i.showModal(formModal(type));
        }
        if (action === "mode") {
            const mode = i.values[0];
            if (!(await precheck(i, ctx, "tiertest", mode))) return;
            return i.showModal(formModal("tiertest", mode));
        }
    },
};
const modals = {
    async tkf(i, ctx, type, mode) {
        const answers = Object.fromEntries(
            TICKET_TYPES[type].questions.map((qn) => [qn.id, i.fields.getTextInputValue(qn.id) || ""]),
        );
        return createTicket(i, ctx, type, answers, mode || null);
    },
    async tkr(i, ctx, action) {
        const t = await ticketFrom(i);
        if (!t) return;
        const reason = i.fields.getTextInputValue("reason");
        if (action === "close") {
            await i.reply({ content: "🔒 Closing…", flags: MessageFlags.Ephemeral });
            return closeTicket(ctx, t, i.user, reason);
        }
        if (action === "schedule") {
            const m = await i.channel.send({
                embeds: [
                    ctx
                        .embed(COLORS.purple)
                        .setTitle("🗓️ Tier test scheduled")
                        .setDescription(`**When:** ${reason}\n**Tester:** ${i.user}\n**Player:** <@${t.opener_id}>`),
                ],
            });
            await m.pin().catch(() => {});
            await setData(t.id, { scheduled: reason });
            return i.reply({ content: "🗓️ Scheduled and pinned.", flags: MessageFlags.Ephemeral });
        }
    },
};
const buttons = {
    async tk(i, ctx, action) {
        const t = await ticketFrom(i);
        if (!t) return;
        switch (action) {
            case "claim":
                return claim(i, ctx, t);
            case "close":
                if (i.user.id !== t.opener_id && !canHandle(ctx, i.member, t))
                    return i.reply({ content: "You can't close this ticket.", flags: MessageFlags.Ephemeral });
                await i.reply({ content: "🔒 Closing…", flags: MessageFlags.Ephemeral });
                return closeTicket(ctx, t, i.user);
            case "closereason":
                if (i.user.id !== t.opener_id && !canHandle(ctx, i.member, t))
                    return i.reply({ content: "You can't close this ticket.", flags: MessageFlags.Ephemeral });
                return i.showModal(reasonModal("tkr:close", "Close with reason"));
            case "schedule":
                if (!canHandle(ctx, i.member, t))
                    return i.reply({ content: "Only tier testers can schedule.", flags: MessageFlags.Ephemeral });
                return i.showModal(
                    new ModalBuilder()
                        .setCustomId("tkr:schedule")
                        .setTitle("Schedule the tier test")
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId("reason")
                                    .setLabel("Date, time and timezone")
                                    .setPlaceholder("e.g. Saturday 18:00 GMT+2")
                                    .setStyle(TextInputStyle.Short)
                                    .setMaxLength(100)
                                    .setRequired(true),
                            ),
                        ),
                );
            case "cr": {
                const [, answer] = i.customId.split(":").slice(1);
                if (i.user.id !== t.opener_id)
                    return i.reply({ content: "Only the person who opened the ticket can answer.", flags: MessageFlags.Ephemeral });
                if (answer === "accept") {
                    await i.update({ components: [] });
                    return closeTicket(ctx, t, i.user, t.data.closeRequest?.reason || "Close request accepted");
                }
                await q("UPDATE tickets SET data = data - 'closeRequest' WHERE id=$1", [t.id]);
                return i.update({
                    embeds: [ctx.embed(COLORS.green).setDescription(`✅ ${i.user} chose to **keep the ticket open**.`)],
                    components: [],
                });
            }
        }
    },
    async pt(i, ctx, action) {
        const t = await ticketFrom(i);
        if (!t) return;
        if (!canHandle(ctx, i.member, t))
            return i.reply({ content: "Only partnership staff can do that.", flags: MessageFlags.Ephemeral });
        if (action === "ourad")
            return i.reply({
                content: `Here's our ad. Use the copy button in the corner:\n\`\`\`\n${OUR_AD}\n\`\`\``.slice(0, 2000),
            });
        if (action === "accept") return partnerAccept(i, ctx, t);
        if (action === "deny") return i.showModal(reasonModal("tkr:close", "Deny partnership (closes ticket)"));
    },
    async rate(i, ctx, id, n) {
        await q("UPDATE tickets SET rating=$2 WHERE id=$1 AND opener_id=$3", [Number(id), Number(n), i.user.id]);
        await ctx.send("log:tickets", {
            embeds: [
                ctx
                    .embed(COLORS.orange)
                    .setTitle("⭐ Ticket rated")
                    .setDescription(`Ticket #${pad(id)} rated **${"⭐".repeat(Number(n))}** by ${i.user}`),
            ],
        });
        return i.update({
            components: i.message.components.filter((r) => r.components[0]?.style === ButtonStyle.Link),
            content: `Thanks for rating us ${"⭐".repeat(Number(n))}!`,
        });
    },
};

// ---------------------------------------------------------------- slash commands
const inTicket = (fn) => async (i, ctx) => {
    const t = await ticketFrom(i);
    if (t) return fn(i, ctx, t);
};
const staffOnly = (fn) =>
    inTicket(async (i, ctx, t) =>
        canHandle(ctx, i.member, t) ? fn(i, ctx, t) : i.reply({ content: "Staff only.", flags: MessageFlags.Ephemeral }),
    );
const commands = [
    {
        data: new SlashCommandBuilder().setName("claim").setDescription("Claim this ticket (admins can force-claim)"),
        run: inTicket((i, ctx, t) => claim(i, ctx, t)),
    },
    {
        data: new SlashCommandBuilder().setName("unclaim").setDescription("Unclaim this ticket"),
        run: inTicket(unclaim),
    },
    {
        data: new SlashCommandBuilder()
            .setName("close")
            .setDescription("Close this ticket")
            .addStringOption((o) => o.setName("reason").setDescription("Reason")),
        run: inTicket(async (i, ctx, t) => {
            if (i.user.id !== t.opener_id && !canHandle(ctx, i.member, t))
                return i.reply({ content: "You can't close this ticket.", flags: MessageFlags.Ephemeral });
            await i.reply({ content: "🔒 Closing…", flags: MessageFlags.Ephemeral });
            return closeTicket(ctx, t, i.user, i.options.getString("reason"));
        }),
    },
    {
        data: new SlashCommandBuilder()
            .setName("closerequest")
            .setDescription("Ask the ticket opener if the ticket can be closed")
            .addStringOption((o) => o.setName("reason").setDescription("Reason"))
            .addIntegerOption((o) =>
                o
                    .setName("hours")
                    .setDescription(`Auto-close after (default ${CLOSE_REQUEST_DEFAULT_H}h)`)
                    .setMinValue(1)
                    .setMaxValue(168),
            ),
        run: staffOnly(async (i, ctx, t) => {
            const hours = i.options.getInteger("hours") ?? CLOSE_REQUEST_DEFAULT_H;
            const reason = i.options.getString("reason");
            const due = Date.now() + hours * HOUR;
            await setData(t.id, { closeRequest: { by: i.user.id, reason, due } });
            return i.reply({
                content: `<@${t.opener_id}>`,
                allowedMentions: { users: [t.opener_id] },
                embeds: [
                    ctx
                        .embed(COLORS.orange)
                        .setTitle("❓ Can we close this ticket?")
                        .setDescription(
                            `${i.user} thinks your issue is sorted.${reason ? `\n**Reason:** ${reason}` : ""}\n\nPress **Close** if you're done, or **Keep open** if you still need help.\nIf you don't answer, it closes automatically <t:${Math.floor(due / 1000)}:R>.`,
                        ),
                ],
                components: [
                    new ActionRowBuilder().addComponents(
                        b("tk:cr:accept", "Close", "✅", ButtonStyle.Success),
                        b("tk:cr:deny", "Keep open", "✋", ButtonStyle.Secondary),
                    ),
                ],
            });
        }),
    },
    {
        data: new SlashCommandBuilder()
            .setName("add")
            .setDescription("Add someone to this ticket")
            .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true)),
        run: staffOnly(async (i, ctx) => {
            const u = i.options.getUser("member");
            await i.channel.permissionOverwrites.edit(u.id, {
                ViewChannel: true,
                SendMessages: true,
                ReadMessageHistory: true,
                AttachFiles: true,
            });
            return i.reply({ embeds: [ctx.embed(COLORS.green).setDescription(`➕ ${u} was added to the ticket.`)] });
        }),
    },
    {
        data: new SlashCommandBuilder()
            .setName("remove")
            .setDescription("Remove someone from this ticket")
            .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true)),
        run: staffOnly(async (i, ctx, t) => {
            const u = i.options.getUser("member");
            if (u.id === t.opener_id)
                return i.reply({ content: "You can't remove the person who opened the ticket.", flags: MessageFlags.Ephemeral });
            await i.channel.permissionOverwrites.delete(u.id).catch(() => {});
            return i.reply({
                embeds: [ctx.embed(COLORS.orange).setDescription(`➖ ${u} was removed from the ticket.`)],
            });
        }),
    },
    {
        data: new SlashCommandBuilder()
            .setName("rename")
            .setDescription("Rename this ticket")
            .addStringOption((o) => o.setName("name").setDescription("New name").setRequired(true)),
        run: staffOnly(async (i, ctx, t) => {
            const n = (t.booster ? "!" : "") + i.options.getString("name");
            await i.channel.setName(n);
            return i.reply({ content: `✏️ Renamed to **${n}**.`, flags: MessageFlags.Ephemeral });
        }),
    },
    {
        data: new SlashCommandBuilder()
            .setName("transfer")
            .setDescription("Transfer this ticket to another staff member")
            .addUserOption((o) => o.setName("member").setDescription("Staff member").setRequired(true)),
        run: inTicket(async (i, ctx, t) => {
            if (t.claimed_by !== i.user.id && !isFull(ctx, i.member))
                return i.reply({ content: "Only the claimer or an admin can transfer.", flags: MessageFlags.Ephemeral });
            const m = await ctx.guild.members.fetch(i.options.getUser("member").id).catch(() => null);
            if (!m || !canHandle(ctx, m, t))
                return i.reply({ content: "That person can't handle this ticket type.", flags: MessageFlags.Ephemeral });
            if (t.claimed_by) await i.channel.permissionOverwrites.delete(t.claimed_by).catch(() => {});
            for (const id of accessRoles(ctx, t))
                await i.channel.permissionOverwrites.edit(id, { SendMessages: false });
            await i.channel.permissionOverwrites.edit(m.id, {
                ViewChannel: true,
                SendMessages: true,
                AttachFiles: true,
                ReadMessageHistory: true,
            });
            await q("UPDATE tickets SET claimed_by=$2 WHERE id=$1", [t.id, m.id]);
            i.channel.setName(channelName(t, m.user.username)).catch(() => {});
            return i.reply({ embeds: [ctx.embed(COLORS.blue).setDescription(`🔁 Ticket transferred to ${m}.`)] });
        }),
    },
];

export default {
    name: "tickets",
    async init(client, ctx) {
        await migrate();
        await ensurePanel(ctx, "tickets", "tickets", panel(ctx));
        setInterval(() => tick(ctx).catch((e) => log.error("tickets tick", e)), 10 * 60_000);
    },
    events: { messageCreate: onMessage },
    selects,
    modals,
    buttons,
    commands,
};
