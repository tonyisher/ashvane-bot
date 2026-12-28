// Verification: new members get Unverified; the website (src/web/verify.js) swaps it for Member.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, MessageFlags } from "discord.js";
import crypto from "node:crypto";
import { SERVER_LINK } from "../config/content.js";
import { DASHBOARD_URL } from "../config/env.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { ensurePanel } from "../lib/panels.js";

async function migrate() {
    await q(
        `CREATE TABLE IF NOT EXISTS verifications (user_id TEXT PRIMARY KEY, ip_hash TEXT, fp_hash TEXT, device_hash TEXT, country TEXT, verified_at TIMESTAMPTZ DEFAULT now())`,
    );
    await q("CREATE INDEX IF NOT EXISTS verifications_ip ON verifications (ip_hash)");
    await q("CREATE INDEX IF NOT EXISTS verifications_fp ON verifications (fp_hash)");
    await q("CREATE INDEX IF NOT EXISTS verifications_dev ON verifications (device_hash)");
    await q(
        "CREATE TABLE IF NOT EXISTS verify_links (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ)",
    );
    await q(
        "CREATE TABLE IF NOT EXISTS verify_overrides (user_id TEXT PRIMARY KEY, by_id TEXT, at TIMESTAMPTZ DEFAULT now())",
    );
}

export const LINK_MINUTES = 15;
function panel(ctx) {
    return {
        embeds: [
            ctx
                .embed(COLORS.brand)
                .setTitle(`✅ Verify to enter ${process.env.COMMUNITY_NAME}`)
                .setDescription(
                    [
                        "To keep the server safe from raids, bots and alt accounts, please verify before chatting.",
                        "",
                        "**How it works**",
                        "1️⃣ Press **Verify** below. You get your own private link.",
                        '2️⃣ Open the link and tick the "I\'m not a robot" box.',
                        "3️⃣ Done! No login needed.",
                        "",
                        "⚠️ Turn off any **VPN or proxy** first. Alt accounts can't be verified.",
                        "-# Having trouble? Ask a staff member for help.",
                    ].join("\n"),
                ),
        ],
        components: [
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId("vf:link")
                    .setStyle(ButtonStyle.Success)
                    .setLabel("Verify")
                    .setEmoji("✅"),
            ),
        ],
    };
}

async function setUnverified(ctx, member, reason) {
    if (member.user.bot || ctx.isOwnerUser(member.id)) return;
    const remove = [ctx.role("member")].filter((id) => id && member.roles.cache.has(id));
    if (remove.length) await member.roles.remove(remove, reason);
    if (ctx.role("unverified") && !member.roles.cache.has(ctx.role("unverified")))
        await member.roles.add(ctx.role("unverified"), reason);
}

async function grantMember(ctx, member, reason) {
    if (ctx.role("member")) await member.roles.add(ctx.role("member"), reason);
    if (ctx.role("unverified") && member.roles.cache.has(ctx.role("unverified")))
        await member.roles.remove(ctx.role("unverified"), reason);
}

/** Called by the website after every check passed. */
export async function onVerified(ctx, member, { pc = {}, override = false, alts = [] } = {}) {
    await grantMember(ctx, member, "Verified on the website");
    const ageDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86400000);
    await ctx.send("log:verify", {
        embeds: [
            ctx
                .embed(COLORS.green)
                .setTitle("✅ Verified")
                .setThumbnail(member.displayAvatarURL())
                .addFields(
                    { name: "Member", value: `${member} · ${member.user.username}\n${member.id}`, inline: true },
                    { name: "Account age", value: `${ageDays} days${ageDays < 7 ? " ⚠️" : ""}`, inline: true },
                    { name: "Country", value: pc.country || "Unknown", inline: true },
                    ...(override
                        ? [
                              {
                                  name: "Note",
                                  value: `Approved by staff despite matching: ${alts.map((a) => `<@${a.id}>`).join(", ") || "none"}`,
                              },
                          ]
                        : []),
                ),
        ],
    });
}

/** Called by the website when verification is refused (VPN or alt). */
export async function onVerifyFailed(ctx, member, { reason, details, alts = [] }) {
    const isAlt = reason === "alt";
    const e = ctx
        .embed(isAlt ? COLORS.red : COLORS.orange)
        .setTitle(isAlt ? "🚫 Verification failed: possible alt account" : "🛡️ Verification failed: VPN / proxy")
        .setThumbnail(member.displayAvatarURL())
        .addFields(
            { name: "Member", value: `${member} · ${member.user.username}\n${member.id}`, inline: true },
            {
                name: "Account age",
                value: `${Math.floor((Date.now() - member.user.createdTimestamp) / 86400000)} days`,
                inline: true,
            },
        );
    if (isAlt)
        e.addFields({
            name: "Matches",
            value: alts
                .map((a) => `<@${a.id}> (${a.id})${a.banned ? " **[BANNED]**" : ""}: ${a.how}`)
                .join("\n")
                .slice(0, 1024),
        });
    else e.addFields({ name: "Details", value: details || "VPN or proxy detected" });
    await ctx.send("log:verify", {
        embeds: [e],
        components: isAlt
            ? [
                  new ActionRowBuilder().addComponents(
                      new ButtonBuilder()
                          .setCustomId(`va:approve:${member.id}`)
                          .setLabel("Not an alt: approve")
                          .setEmoji("✅")
                          .setStyle(ButtonStyle.Success),
                      new ButtonBuilder()
                          .setCustomId(`va:kick:${member.id}`)
                          .setLabel("Kick")
                          .setEmoji("👢")
                          .setStyle(ButtonStyle.Danger),
                  ),
              ]
            : [],
    });
    if (isAlt) {
        await member
            .send({
                embeds: [
                    ctx
                        .embed(COLORS.red)
                        .setTitle("Verification failed")
                        .setDescription(
                            `Your verification in ${SERVER_LINK} failed because this account looks like an **alt** of an account that is already in the server (or banned).\n\nIf this is a mistake (for example, a sibling on the same Wi-Fi), open a ticket or ask a staff member and they can approve you.`,
                        ),
                ],
            })
            .catch(() => {});
    }
}

const buttons = {
    async vf(i, ctx) {
        const m = i.member;
        if (!ctx.has(m, "unverified") && (ctx.has(m, "member") || ctx.isOwnerUser(m.id)))
            return i.reply({ content: "✅ You're already verified!", flags: MessageFlags.Ephemeral });
        // one live link per person: old unused links stop working
        await q("DELETE FROM verify_links WHERE user_id=$1 AND used_at IS NULL", [m.id]);
        const token = crypto.randomBytes(24).toString("base64url");
        await q(
            `INSERT INTO verify_links (token, user_id, expires_at) VALUES ($1,$2, now() + interval '${LINK_MINUTES} minutes')`,
            [token, m.id],
        );
        return i.reply({
            flags: MessageFlags.Ephemeral,
            embeds: [
                ctx
                    .embed(COLORS.brand)
                    .setTitle("🔐 Your private verification link")
                    .setDescription(
                        `Press the button to verify. This link is **only for you**: don't share it.\n\nIt works once and expires <t:${Math.floor(Date.now() / 1000) + LINK_MINUTES * 60}:R>. Need a new one? Press **Verify** again.`,
                    ),
            ],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setStyle(ButtonStyle.Link)
                        .setLabel("Open my verification link")
                        .setEmoji("🔗")
                        .setURL(`${DASHBOARD_URL}/verify/${token}`),
                ),
            ],
        });
    },
    async va(i, ctx, action, userId) {
        if (ctx.staffLevel(i.member) < 2 && !ctx.isBypassed(i.member))
            return i.reply({ content: "Moderators and above only.", flags: MessageFlags.Ephemeral });
        const member = await ctx.guild.members.fetch(userId).catch(() => null);
        if (!member) return i.update({ components: [], content: "⚠️ They are no longer in the server." });
        if (action === "approve") {
            await q(
                "INSERT INTO verify_overrides (user_id, by_id) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET by_id=$2, at=now()",
                [userId, i.user.id],
            );
            await grantMember(ctx, member, `Approved by ${i.user.username}`);
            await member
                .send({
                    embeds: [
                        ctx
                            .embed(COLORS.green)
                            .setDescription(
                                `✅ A staff member approved you in ${SERVER_LINK}. You now have full access!`,
                            ),
                    ],
                })
                .catch(() => {});
            return i.update({ components: [], content: `✅ Approved by ${i.user}.` });
        }
        if (action === "kick") {
            await member.kick(`Alt account (verification) by ${i.user.username}`);
            return i.update({ components: [], content: `👢 Kicked by ${i.user}.` });
        }
    },
};

const commands = [
    {
        data: new SlashCommandBuilder()
            .setName("unverify")
            .setDescription("Make a member verify again (keeps their other roles)")
            .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true)),
        async run(i, ctx) {
            if (ctx.staffLevel(i.member) < 3 && !ctx.isBypassed(i.member))
                return i.reply({ content: "Admins and above only.", flags: MessageFlags.Ephemeral });
            const m = await ctx.guild.members.fetch(i.options.getUser("member").id).catch(() => null);
            if (!m) return i.reply({ content: "Member not found.", flags: MessageFlags.Ephemeral });
            if (ctx.isOwnerUser(m.id))
                return i.reply({ content: "The server owner can't be unverified.", flags: MessageFlags.Ephemeral });
            await setUnverified(ctx, m, `Unverified by ${i.user.username}`);
            return i.reply({ content: `🔁 ${m} must verify again. Their other roles were kept.`, flags: MessageFlags.Ephemeral });
        },
    },
    {
        data: new SlashCommandBuilder()
            .setName("verify-everyone")
            .setDescription("Owner only: make every member (except the owner) verify again"),
        async run(i, ctx) {
            if (!ctx.canGrantAdmin(i.member))
                return i.reply({ content: "Owner, Co-Owner or Manager only.", flags: MessageFlags.Ephemeral });
            await i.reply({
                content: "⏳ Switching everyone to Unverified… this can take a few minutes.",
                flags: MessageFlags.Ephemeral,
            });
            const all = await ctx.guild.members.fetch();
            let n = 0;
            for (const m of all.values()) {
                if (m.user.bot || ctx.isOwnerUser(m.id) || ctx.has(m, "unverified")) continue;
                await setUnverified(ctx, m, "Re-verification rollout").catch((e) =>
                    log.warn("unverify", m.id, e.message),
                );
                n++;
                await new Promise((r) => setTimeout(r, 400));
            }
            await ctx.send("general", {
                content: "@everyone please verify again!",
                embeds: [
                    ctx
                        .embed(COLORS.brand)
                        .setTitle("🔐 New verification")
                        .setDescription(
                            `We've upgraded our security. Please head to ${ctx.channel("verify")} and press **Verify** to get access back. It takes 10 seconds!`,
                        ),
                ],
                allowedMentions: { parse: ["everyone"] },
            });
            return i.followUp({
                content: `✅ ${n} members switched to Unverified and the announcement was posted.`,
                flags: MessageFlags.Ephemeral,
            });
        },
    },
];

export default {
    name: "verification",
    async init(client, ctx) {
        await migrate();
        await ensurePanel(ctx, "verify", "verify", panel(ctx));
    },
    events: {
        async guildMemberAdd(member, ctx) {
            if (member.guild.id !== ctx.guild.id) return;
            await setUnverified(ctx, member, "New member: must verify").catch((e) =>
                log.warn("join unverified", e.message),
            );
        },
    },
    buttons,
    commands,
};
export { setUnverified };
