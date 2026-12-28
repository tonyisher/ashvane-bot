// Applications: Staff (15 questions over 3 pop-ups) and Content Creator (5 questions).
// Answers go to staff chat with Accept / Deny; the applicant gets a DM with the decision.
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    SlashCommandBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    MessageFlags,
} from "discord.js";
import { COMMUNITY_NAME } from "../config/brand.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { ensurePanel } from "../lib/panels.js";

// [label (≤45), hint (≤100), long?]
const STAFF_Q = [
    ["Minecraft IGN and Discord username", "Your Bedrock gamertag and Discord @"],
    ["How old are you?", "Just the number"],
    ["Region and timezone", "e.g. EU, GMT+1"],
    ["Hours a week you can be active", "e.g. 10-15 hours"],
    ["Role you want and why", "Helper / Tier Tester / Moderator, and why that one", true],
    ["Past staff experience", "Servers, your role and how big they were", true],
    ["Why staff here specifically?", `Why ${COMMUNITY_NAME}?`, true],
    ["Why you over other applicants?", "What makes you the better pick", true],
    ["Two members insulting each other in chat", "Walk us through exactly what you do", true],
    ["A friend of yours breaks a rule", "What do you do?", true],
    ['"Falsely banned" but evidence shows cheats', "Someone says this in a ticket. How do you handle it?", true],
    ["Member spam-pings staff + posts invites", "What steps do you take, in order?", true],
    ["Best modes and your tier", "Needed if you're applying for Tier Tester"],
    ["Ever been punished here or on big servers?", "Banned, muted, warned. Be honest; we check.", true],
    ["Anything else we should know?", "Optional", true],
];
const CREATOR_Q = [
    ["Channel link(s)", "YouTube / TikTok / Twitch links"],
    ["Subscribers / followers", "Your biggest platform's count"],
    ["What content do you make?", "e.g. Bedrock PvP montages, tier tests, guides", true],
    ["How often do you upload or stream?", "e.g. 2 videos a week"],
    ["Why do you want the Famous role?", "And what you'd bring to the server", true],
];
const FORMS = {
    staff: { label: "Staff", emoji: "🛡️", qs: STAFF_Q, cooldownDays: 14 },
    creator: { label: "Content Creator", emoji: "🎬", qs: CREATOR_Q, cooldownDays: 14 },
};
const PAGE = 5;
const drafts = new Map(); // userId -> { type, answers: [] , at }

async function migrate() {
    await q(`CREATE TABLE IF NOT EXISTS applications (id SERIAL PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, answers JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', reviewer_id TEXT, reason TEXT, message_id TEXT, created_at TIMESTAMPTZ DEFAULT now(), decided_at TIMESTAMPTZ)`);
}

function pageModal(type, page) {
    const f = FORMS[type];
    const pages = Math.ceil(f.qs.length / PAGE);
    const m = new ModalBuilder()
        .setCustomId(`apm:${type}:${page}`)
        .setTitle(`${f.label} application${pages > 1 ? ` (${page + 1}/${pages})` : ""}`);
    f.qs.slice(page * PAGE, page * PAGE + PAGE).forEach(([label, hint, long], n) => {
        const idx = page * PAGE + n;
        m.addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId(`q${idx}`)
                    .setLabel(label)
                    .setPlaceholder(hint)
                    .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short)
                    .setMaxLength(long ? 1000 : 150)
                    .setRequired(!/optional/i.test(hint)),
            ),
        );
    });
    return m;
}

const panel = (ctx) => ({
    embeds: [
        ctx
            .embed(COLORS.brand)
            .setTitle("📝 Applications")
            .setDescription(
                [
                    `Want to help run ${COMMUNITY_NAME}? Pick an application below.`,
                    "",
                    "🛡️ **Staff**: Helper, Tier Tester or Moderator. 15 questions.",
                    "🎬 **Content Creator**: get the **Famous** role. 5 questions.",
                    "",
                    "-# Answer honestly and in detail. You can apply again 14 days after a decision.",
                ].join("\n"),
            ),
    ],
    components: [
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId("ap:pick")
                .setPlaceholder("Choose an application")
                .addOptions(
                    Object.entries(FORMS).map(([k, f]) => ({
                        label: `${f.label} application`,
                        value: k,
                        emoji: f.emoji,
                    })),
                ),
        ),
    ],
});

async function canApply(i, type) {
    const open = (
        await q("SELECT id FROM applications WHERE user_id=$1 AND type=$2 AND status='pending'", [i.user.id, type])
    ).rows[0];
    if (open) return "⏳ You already have a pending application. Staff will get back to you.";
    const last = (
        await q(
            "SELECT decided_at FROM applications WHERE user_id=$1 AND type=$2 AND status<>'pending' ORDER BY decided_at DESC LIMIT 1",
            [i.user.id, type],
        )
    ).rows[0];
    const next = last && new Date(last.decided_at).getTime() + FORMS[type].cooldownDays * 86400e3;
    if (next && next > Date.now()) return `⏳ You can apply again <t:${Math.floor(next / 1000)}:R>.`;
    return null;
}

function reviewView(ctx, a, user) {
    const f = FORMS[a.type];
    const e = ctx
        .embed(a.status === "accepted" ? COLORS.green : a.status === "denied" ? COLORS.red : COLORS.purple)
        .setAuthor({ name: `${f.label} application #${a.id}`, iconURL: user?.displayAvatarURL?.() })
        .setDescription(
            `**Applicant:** <@${a.user_id}>${user ? ` (${user.username})` : ""}\n**Submitted:** <t:${Math.floor(new Date(a.created_at) / 1000)}:R>` +
                (a.status !== "pending"
                    ? `\n**${a.status === "accepted" ? "✅ Accepted" : "❌ Denied"} by** <@${a.reviewer_id}>${a.reason ? `\n**Reason:** ${a.reason}` : ""}`
                    : ""),
        );
    const fields = f.qs.map(([label], n) => ({
        name: `${n + 1}. ${label}`,
        value: (a.answers[n] || "-").slice(0, 1024),
    }));
    const embeds = [e.addFields(fields.slice(0, 8))];
    if (fields.length > 8) embeds.push(ctx.embed(e.data.color).addFields(fields.slice(8)));
    const components =
        a.status === "pending"
            ? [
                  new ActionRowBuilder().addComponents(
                      new ButtonBuilder()
                          .setCustomId(`ap:accept:${a.id}`)
                          .setLabel("Accept")
                          .setEmoji("✅")
                          .setStyle(ButtonStyle.Success),
                      new ButtonBuilder()
                          .setCustomId(`ap:deny:${a.id}`)
                          .setLabel("Deny")
                          .setEmoji("❌")
                          .setStyle(ButtonStyle.Danger),
                  ),
              ]
            : [];
    return { embeds, components };
}

const canReview = (ctx, m) => ctx.staffLevel(m) >= 3 || ctx.isBypassed(m);

async function submit(i, ctx, d) {
    drafts.delete(i.user.id);
    const a = (
        await q("INSERT INTO applications (user_id, type, answers) VALUES ($1,$2,$3) RETURNING *", [
            i.user.id,
            d.type,
            JSON.stringify(d.answers),
        ])
    ).rows[0];
    const msg = await ctx.send("staffchat", {
        content: ctx.role("admin") ? `<@&${ctx.role("admin")}> new application` : "New application",
        ...reviewView(ctx, a, i.user),
        allowedMentions: { roles: ctx.role("admin") ? [ctx.role("admin")] : [] },
    });
    if (msg) await q("UPDATE applications SET message_id=$2 WHERE id=$1", [a.id, msg.id]);
    log.info(`Application #${a.id} (${d.type}) from ${i.user.username}`);
    return `✅ Your **${FORMS[d.type].label}** application (#${a.id}) was sent! You'll get a DM when staff decide.`;
}

const selects = {
    async ap(i, ctx) {
        const type = i.values[0];
        const no = await canApply(i, type);
        if (no) return i.reply({ content: no, flags: MessageFlags.Ephemeral });
        drafts.set(i.user.id, { type, answers: [], at: Date.now() });
        return i.showModal(pageModal(type, 0));
    },
};
const buttons = {
    async ap(i, ctx, action, id) {
        if (action === "next") {
            const d = drafts.get(i.user.id);
            if (!d)
                return i.reply({ content: "Your draft expired. Please start again from the panel.", flags: MessageFlags.Ephemeral });
            return i.showModal(pageModal(d.type, Number(id)));
        }
        if (!canReview(ctx, i.member))
            return i.reply({ content: "Only Admins and above can review applications.", flags: MessageFlags.Ephemeral });
        const a = (await q("SELECT * FROM applications WHERE id=$1", [Number(id)])).rows[0];
        if (!a || a.status !== "pending")
            return i.reply({ content: "This application was already reviewed.", flags: MessageFlags.Ephemeral });
        return i.showModal(
            new ModalBuilder()
                .setCustomId(`apr:${action}:${a.id}`)
                .setTitle(`${action === "accept" ? "Accept" : "Deny"} application #${a.id}`)
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("reason")
                            .setLabel(
                                action === "accept"
                                    ? "Message to the applicant (optional)"
                                    : "Reason (sent to the applicant)",
                            )
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(action === "deny")
                            .setMaxLength(500),
                    ),
                ),
        );
    },
};
const modals = {
    async apm(i, ctx, type, pageStr) {
        const page = Number(pageStr);
        const f = FORMS[type];
        const d = drafts.get(i.user.id) || { type, answers: [] };
        d.at = Date.now();
        f.qs.slice(page * PAGE, page * PAGE + PAGE).forEach((_, n) => {
            d.answers[page * PAGE + n] = i.fields.getTextInputValue(`q${page * PAGE + n}`).trim();
        });
        drafts.set(i.user.id, d);
        const pages = Math.ceil(f.qs.length / PAGE);
        if (page + 1 < pages) {
            return i.reply({
                flags: MessageFlags.Ephemeral,
                content: `✅ Page ${page + 1} of ${pages} saved. Press continue for the next questions.`,
                components: [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`ap:next:${page + 1}`)
                            .setLabel(`Continue (${page + 2}/${pages})`)
                            .setStyle(ButtonStyle.Primary),
                    ),
                ],
            });
        }
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        return i.editReply(await submit(i, ctx, d));
    },
    async apr(i, ctx, action, id) {
        if (!canReview(ctx, i.member))
            return i.reply({ content: "Only Admins and above can review applications.", flags: MessageFlags.Ephemeral });
        const reason = i.fields.getTextInputValue("reason").trim() || null;
        const a = (
            await q(
                "UPDATE applications SET status=$2, reviewer_id=$3, reason=$4, decided_at=now() WHERE id=$1 AND status='pending' RETURNING *",
                [Number(id), action === "accept" ? "accepted" : "denied", i.user.id, reason],
            )
        ).rows[0];
        if (!a) return i.reply({ content: "This application was already reviewed.", flags: MessageFlags.Ephemeral });
        const user = await ctx.client.users.fetch(a.user_id).catch(() => null);
        await i.update(reviewView(ctx, a, user));
        const f = FORMS[a.type];
        const dm =
            action === "accept"
                ? `🎉 Your **${f.label}** application to ${COMMUNITY_NAME} was **accepted**!${reason ? `\n\n${reason}` : ""}\n\nA staff member will contact you about next steps.`
                : `Your **${f.label}** application to ${COMMUNITY_NAME} was **denied**.\n**Reason:** ${reason}\n\nYou can apply again in ${f.cooldownDays} days.`;
        const sent = await user
            ?.send(dm)
            .then(() => true)
            .catch(() => false);
        if (!sent)
            await i.followUp({
                content: `⚠️ Couldn't DM <@${a.user_id}> (DMs closed). Let them know yourself.`,
                flags: MessageFlags.Ephemeral,
            });
        await ctx.send("log:mod", {
            embeds: [
                ctx
                    .embed(action === "accept" ? COLORS.green : COLORS.red)
                    .setDescription(
                        `📝 ${f.label} application #${a.id} from <@${a.user_id}> **${a.status}** by ${i.user}`,
                    ),
            ],
        });
    },
};

const commands = [
    {
        data: new SlashCommandBuilder().setName("applications").setDescription("Admin: list pending applications"),
        async run(i, ctx) {
            if (!canReview(ctx, i.member)) return i.reply({ content: "Admins and above only.", flags: MessageFlags.Ephemeral });
            const rows = (await q("SELECT * FROM applications WHERE status='pending' ORDER BY created_at")).rows;
            const ch = ctx.channels.staffchat;
            return i.reply({
                flags: MessageFlags.Ephemeral,
                embeds: [
                    ctx
                        .embed(COLORS.purple)
                        .setTitle("📝 Pending applications")
                        .setDescription(
                            rows
                                .map(
                                    (a) =>
                                        `**#${a.id}** ${FORMS[a.type].label} · <@${a.user_id}> · <t:${Math.floor(new Date(a.created_at) / 1000)}:R>${a.message_id && ch ? ` · [open](https://discord.com/channels/${ctx.guild.id}/${ch}/${a.message_id})` : ""}`,
                                )
                                .join("\n") || "None 🎉",
                        ),
                ],
            });
        },
    },
];

export default {
    name: "applications",
    async init(client, ctx) {
        await migrate();
        await ensurePanel(ctx, "applications", "applications", panel(ctx));
        setInterval(() => {
            for (const [k, d] of drafts) if (Date.now() - d.at > 3600e3) drafts.delete(k);
        }, 600e3);
    },
    selects,
    buttons,
    modals,
    commands,
};
