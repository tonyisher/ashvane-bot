// Security: anti-nuke, admin-permission guard, bot-add guard, anti-raid, anti-spam, quarantine, Bypass sync.
import { AuditLogEvent as A, GuildVerificationLevel, PermissionFlagsBits as P, SlashCommandBuilder, MessageFlags } from "discord.js";
import { BOT_NAME, COMMUNITY_NAME, INVITE_URL } from "../config/brand.js";
import { COLORS } from "../lib/context.js";
import { getSetting, q, setSetting } from "../lib/db.js";
import { log } from "../lib/logger.js";

const DEFAULTS = { antinuke: true, antiraid: true, antispam: true, honeypot: true };
export async function securityOn(part) {
    const s = { ...DEFAULTS, ...(await getSetting("security", {})) };
    return s[part];
}

// Staff-type roles are NOT given back automatically after a quarantine (an owner re-adds them).
const NO_RESTORE = [
    "asterisk",
    "bypass",
    "owner",
    "coowner",
    "manager",
    "developer",
    "admin",
    "moderator",
    "helper",
    "tiertester",
    "staff",
    "partnermgr",
    "alert:support",
    "alert:report",
    "alert:tiertest",
    "alert:admin",
    "alert:apps",
];

const HOUR = 3600_000;
const MAX_TIMEOUT = 28 * 24 * HOUR - 60_000;

// ------------------------------------------------------------------ quarantine
export async function quarantine(
    ctx,
    member,
    reason,
    { by = `${BOT_NAME} (automatic)`, escalate = true, minutes } = {},
) {
    if (!member || ctx.isBypassed(member)) return null;
    const prev = (await q("SELECT * FROM quarantines WHERE user_id=$1", [member.id])).rows[0];
    const within24h = prev?.last_offence && Date.now() - new Date(prev.last_offence).getTime() < 24 * HOUR;
    const offences = escalate ? (within24h ? prev.offences + 1 : 1) : prev?.offences || 1;
    const ms = minutes ? minutes * 60_000 : Math.min(HOUR * 2 ** (offences - 1), MAX_TIMEOUT);
    const until = new Date(Date.now() + ms);

    const qRole = ctx.role("quarantined");
    const removable = member.roles.cache.filter(
        (r) => r.id !== ctx.guild.id && !r.managed && r.id !== qRole && r.editable,
    );
    const saved = prev?.active ? prev.saved_roles : removable.map((r) => r.id);

    await member.roles
        .set([qRole, ...member.roles.cache.filter((r) => r.managed).map((r) => r.id)], `Quarantine: ${reason}`)
        .catch((e) => log.error("quarantine roles", e));
    // remove roles first: admins cannot be timed out
    await member.timeout(Math.min(ms, MAX_TIMEOUT), `Quarantine: ${reason}`).catch(() => {});
    await q(
        `INSERT INTO quarantines (user_id, active, until, offences, last_offence, saved_roles, reason)
           VALUES ($1, TRUE, $2, $3, now(), $4, $5)
           ON CONFLICT (user_id) DO UPDATE SET active=TRUE, until=$2, offences=$3, last_offence=now(), saved_roles=$4, reason=$5`,
        [member.id, until, offences, JSON.stringify(saved), reason],
    );
    await q("INSERT INTO mod_cases (user_id, moderator_id, action, reason) VALUES ($1,$2,$3,$4)", [
        member.id,
        null,
        "quarantine",
        reason,
    ]);

    const human = humanDuration(ms);
    await member
        .send({
            embeds: [
                ctx
                    .embed(COLORS.red)
                    .setTitle("🔒 You have been quarantined")
                    .setDescription(
                        `You have been quarantined in **[${COMMUNITY_NAME}](${INVITE_URL})** for **${human}**.\n\n**Reason:** ${reason}\n\nYour roles have been removed and you can't see any channels until it ends.${offences > 1 ? `\n\n⚠️ This is offence **#${offences}** in 24 hours, so the quarantine doubled.` : ""}`,
                    ),
            ],
        })
        .catch(() => {});

    const staffRoles = saved.filter((id) => NO_RESTORE.some((k) => ctx.role(k) === id));
    const e = ctx
        .embed(COLORS.red)
        .setTitle("🔒 Member quarantined")
        .setThumbnail(member.displayAvatarURL())
        .addFields(
            { name: "Member", value: `${member} (\`${member.user.username}\` · ${member.id})` },
            { name: "Reason", value: reason },
            { name: "Duration", value: `${human} · ends <t:${Math.floor(until / 1000)}:R>`, inline: true },
            { name: "Offence", value: `#${offences} in 24h`, inline: true },
            { name: "By", value: by, inline: true },
        );
    if (staffRoles.length)
        e.addFields({
            name: "Staff roles removed (not restored automatically)",
            value: staffRoles.map((id) => `<@&${id}>`).join(" "),
        });
    await ctx.send("log:security", { embeds: [e] });
    return { offences, until };
}

export async function release(ctx, userId, by = `${BOT_NAME} (time served)`) {
    const row = (await q("SELECT * FROM quarantines WHERE user_id=$1 AND active", [userId])).rows[0];
    if (!row) return false;
    await q("UPDATE quarantines SET active=FALSE WHERE user_id=$1", [userId]);
    const member = await ctx.guild.members.fetch(userId).catch(() => null);
    if (!member) return true;
    const restore = row.saved_roles.filter(
        (id) => !NO_RESTORE.some((k) => ctx.role(k) === id) && ctx.guild.roles.cache.get(id)?.editable,
    );
    await member.roles.remove(ctx.role("quarantined"), "Quarantine ended").catch(() => {});
    if (restore.length) await member.roles.add(restore, "Quarantine ended: restoring roles").catch(() => {});
    await member.timeout(null).catch(() => {});
    await ctx.send("log:security", {
        embeds: [
            ctx
                .embed(COLORS.green)
                .setTitle("🔓 Quarantine ended")
                .setDescription(`${member} · ${by}\nRestored ${restore.length} roles.`),
        ],
    });
    return true;
}

function humanDuration(ms) {
    const m = Math.round(ms / 60_000);
    if (m < 60) return `${m} minute${m === 1 ? "" : "s"}`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} hour${h === 1 ? "" : "s"}`;
    return `${Math.round(h / 24)} days`;
}

// ------------------------------------------------------------------ anti-nuke
const LIMITS = {
    // action: [count, window seconds]
    [A.ChannelDelete]: [3, 60],
    [A.RoleDelete]: [3, 60],
    [A.MemberBanAdd]: [4, 60],
    [A.MemberKick]: [5, 60],
    [A.ChannelCreate]: [6, 60],
    [A.RoleCreate]: [6, 60],
    [A.WebhookCreate]: [3, 60],
    [A.MemberPrune]: [1, 60],
    [A.EmojiDelete]: [5, 60],
    [A.ChannelOverwriteUpdate]: [12, 60],
};
const NAMES = {
    [A.ChannelDelete]: "channel deletes",
    [A.RoleDelete]: "role deletes",
    [A.MemberBanAdd]: "bans",
    [A.MemberKick]: "kicks",
    [A.ChannelCreate]: "channel creates",
    [A.RoleCreate]: "role creates",
    [A.WebhookCreate]: "webhook creates",
    [A.MemberPrune]: "member prune",
    [A.EmojiDelete]: "emoji deletes",
    [A.ChannelOverwriteUpdate]: "permission edits",
};
const hits = new Map(); // `${executor}:${action}` -> timestamps

async function punishExecutor(ctx, executorId, reason) {
    const member = await ctx.guild.members.fetch(executorId).catch(() => null);
    if (!member || ctx.isBypassed(member)) return;
    if (member.user.bot) {
        await member.kick(`Anti-nuke: ${reason}`).catch(() => {});
        await ctx.send("log:security", {
            content: ownerPing(ctx),
            embeds: [
                ctx
                    .embed(COLORS.red)
                    .setTitle("🚨 Bot removed by anti-nuke")
                    .setDescription(`${member.user.tag} (${member.id})\n**Reason:** ${reason}`),
            ],
        });
        return;
    }
    await quarantine(ctx, member, reason);
    await ctx.send("log:security", {
        content: ownerPing(ctx),
        embeds: [
            ctx
                .embed(COLORS.red)
                .setTitle("🚨 Anti-nuke triggered")
                .setDescription(`${member} was quarantined.\n**Reason:** ${reason}`),
        ],
    });
}
const ownerPing = (ctx) =>
    [ctx.role("owner"), ctx.role("coowner")]
        .filter(Boolean)
        .map((id) => `<@&${id}>`)
        .join(" ");

async function onAudit(entry, guild, ctx) {
    if (guild.id !== ctx.guild.id || !entry.executorId || entry.executorId === ctx.client.user.id) return;
    if (!(await securityOn("antinuke"))) return;
    const executor = await guild.members.fetch(entry.executorId).catch(() => null);
    if (executor && ctx.isBypassed(executor)) return;

    // 1. Administrator guard
    if (entry.action === A.RoleCreate || entry.action === A.RoleUpdate) {
        const permChange = entry.changes.find((c) => c.key === "permissions");
        if (permChange) {
            const before = BigInt(permChange.old ?? 0),
                after = BigInt(permChange.new ?? 0);
            if (after & P.Administrator && !(before & P.Administrator) && !ctx.canGrantAdmin(executor)) {
                const role =
                    guild.roles.cache.get(entry.targetId) ||
                    (await guild.roles.fetch(entry.targetId).catch(() => null));
                if (role?.editable)
                    await role
                        .setPermissions(
                            after & ~P.Administrator,
                            "Admin guard: only Owner, Co-Owner or Manager can grant Administrator",
                        )
                        .catch(() => {});
                await adminViolation(
                    ctx,
                    executor,
                    `Tried to give the role **${role?.name ?? entry.targetId}** the Administrator permission`,
                );
                return;
            }
        }
    }
    if (entry.action === A.MemberRoleUpdate) {
        const added = entry.changes.find((c) => c.key === "$add")?.new || [];
        const adminRoles = added
            .map((r) => guild.roles.cache.get(r.id))
            .filter((r) => r && r.permissions.has(P.Administrator));
        if (adminRoles.length && !ctx.canGrantAdmin(executor)) {
            const target = await guild.members.fetch(entry.targetId).catch(() => null);
            if (target)
                await target.roles.remove(adminRoles, "Admin guard: unauthorised admin role grant").catch(() => {});
            await adminViolation(
                ctx,
                executor,
                `Tried to give ${target ?? entry.targetId} an Administrator role (${adminRoles.map((r) => r.name).join(", ")})`,
            );
            return;
        }
    }
    // 2. Bot added by someone who isn't allowed
    if (entry.action === A.BotAdd && !ctx.canGrantAdmin(executor)) {
        const bot = await guild.members.fetch(entry.targetId).catch(() => null);
        if (bot) await bot.kick("Anti-nuke: bot added without permission").catch(() => {});
        await adminViolation(ctx, executor, `Added a bot (${bot?.user.tag ?? entry.targetId}) without permission`);
        return;
    }
    // 3. Rate limits
    const lim = LIMITS[entry.action];
    if (!lim) return;
    const k = `${entry.executorId}:${entry.action}`;
    const now = Date.now();
    const arr = (hits.get(k) || []).filter((t) => now - t < lim[1] * 1000);
    arr.push(now);
    hits.set(k, arr);
    if (arr.length >= lim[0]) {
        hits.delete(k);
        await punishExecutor(ctx, entry.executorId, `${arr.length} ${NAMES[entry.action]} in ${lim[1]}s`);
    }
}

async function adminViolation(ctx, executor, what) {
    if (!executor) return;
    const res = await quarantine(ctx, executor, `${what}. Only Owner, Co-Owner or Manager can do this.`);
    await ctx.send("staffchangelog", {
        embeds: [
            ctx
                .embed(COLORS.orange)
                .setTitle("🛡️ Security notice")
                .setDescription(
                    `${executor} was quarantined.\n**What happened:** ${what}\n\nReminder: only **Owner**, **Co-Owner** and **Manager** may create or hand out roles with Administrator. Anything else is reverted automatically.`,
                ),
        ],
    });
    return res;
}

// ------------------------------------------------------------------ anti-raid
const joins = [];
let raidUntil = 0,
    savedLevel = null;
async function onJoin(member, ctx) {
    if (member.guild.id !== ctx.guild.id || member.user.bot) return;
    if (!(await securityOn("antiraid"))) return;
    const now = Date.now();
    joins.push(now);
    while (joins.length && now - joins[0] > 20_000) joins.shift();
    if (joins.length >= 8 && now > raidUntil) {
        raidUntil = now + 10 * 60_000;
        savedLevel = ctx.guild.verificationLevel;
        await ctx.guild.setVerificationLevel(GuildVerificationLevel.VeryHigh, "Anti-raid: join flood").catch(() => {});
        await ctx.send("log:security", {
            content: ownerPing(ctx),
            embeds: [
                ctx
                    .embed(COLORS.red)
                    .setTitle("🚨 Raid detected")
                    .setDescription(
                        `${joins.length} joins in 20 seconds. **Raid mode is on for 10 minutes.**\n• Verification level raised to Highest\n• New accounts (under 7 days) joining now are kicked`,
                    ),
            ],
        });
        setTimeout(async () => {
            if (savedLevel !== null)
                await ctx.guild.setVerificationLevel(savedLevel, "Anti-raid: raid mode ended").catch(() => {});
            await ctx.send("log:security", { embeds: [ctx.embed(COLORS.green).setTitle("✅ Raid mode ended")] });
        }, 10 * 60_000);
    }
    if (now < raidUntil && now - member.user.createdTimestamp < 7 * 24 * HOUR) {
        await member
            .send(
                `${COMMUNITY_NAME} is under a raid right now and isn't accepting new accounts. Please try again later.`,
            )
            .catch(() => {});
        await member.kick("Anti-raid: new account during raid").catch(() => {});
    }
}

// ------------------------------------------------------------------ anti-spam
const recent = new Map(); // userId -> [{t, content, id, channelId}]
const strikes = new Map(); // userId -> { n, t }
const INVITE = /(discord\.(gg|io|me|li)|discord(app)?\.com\/invite)\/[a-z0-9-]+/i;

async function onMessage(msg, ctx) {
    if (!msg.guild || msg.guild.id !== ctx.guild.id || msg.author.bot || !msg.member) return;
    if (ctx.isBypassed(msg.member) || ctx.isStaff(msg.member)) return;
    if (msg.channelId === ctx.channels.honeypot) return; // honeypot module handles it
    if (!(await securityOn("antispam"))) return;

    const now = Date.now();
    const list = (recent.get(msg.author.id) || []).filter((m) => now - m.t < 30_000);
    list.push({ t: now, content: msg.content.trim().toLowerCase(), id: msg.id, channelId: msg.channelId });
    recent.set(msg.author.id, list);

    let reason = null;
    const inviteAllowed = [ctx.channels.selfpromo, ctx.channels.partnerships].includes(msg.channelId);
    if (!inviteAllowed && INVITE.test(msg.content)) reason = "Posting server invites";
    else if (new Set(msg.mentions.users.keys()).size >= 5) reason = "Mass mentions";
    else if (list.filter((m) => now - m.t < 5_000).length >= 6) reason = "Message flooding";
    else if (msg.content.length > 3 && list.filter((m) => m.content === list.at(-1).content).length >= 4)
        reason = "Repeated messages";
    if (!reason) return;

    // delete the offending burst
    const toDelete = reason === "Posting server invites" || reason === "Mass mentions" ? [list.at(-1)] : list;
    for (const m of toDelete) {
        const ch = ctx.guild.channels.cache.get(m.channelId);
        await ch?.messages.delete(m.id).catch(() => {});
    }
    recent.set(msg.author.id, []);

    const s = strikes.get(msg.author.id);
    const n = s && now - s.t < 6 * HOUR ? s.n + 1 : 1;
    strikes.set(msg.author.id, { n, t: now });
    const mins = [5, 30, 120, 720][Math.min(n - 1, 3)];
    await msg.member.timeout(mins * 60_000, `Anti-spam: ${reason}`).catch(() => {});
    await q("INSERT INTO mod_cases (user_id, moderator_id, action, reason) VALUES ($1,$2,$3,$4)", [
        msg.author.id,
        null,
        "timeout",
        `Anti-spam: ${reason}`,
    ]);
    await msg.channel
        .send({ content: `${msg.author}, you've been timed out for **${mins} minutes**: ${reason.toLowerCase()}.` })
        .then((m) => setTimeout(() => m.delete().catch(() => {}), 10_000))
        .catch(() => {});
    await ctx.send("log:mod", {
        embeds: [
            ctx
                .embed(COLORS.orange)
                .setTitle("⏱️ Auto timeout")
                .setThumbnail(msg.author.displayAvatarURL())
                .addFields(
                    { name: "Member", value: `${msg.author} (${msg.author.id})` },
                    { name: "Reason", value: reason, inline: true },
                    { name: "Duration", value: `${mins} min (strike ${n})`, inline: true },
                    { name: "Channel", value: `${msg.channel}`, inline: true },
                ),
        ],
    });
}

// ------------------------------------------------------------------ Bypass sync
async function onMemberUpdate(oldM, newM, ctx) {
    if (newM.guild.id !== ctx.guild.id) return;
    const gained = (k) => !oldM.roles.cache.has(ctx.role(k)) && newM.roles.cache.has(ctx.role(k));
    if ((gained("asterisk") || gained("owner")) && !newM.roles.cache.has(ctx.role("bypass"))) {
        await newM.roles.add(ctx.role("bypass"), "Auto: * / Owner always get Bypass").catch(() => {});
    }
    // A quarantined member must not get roles back early (except by the bot or bypassed staff, checked via audit log elsewhere)
}

// ------------------------------------------------------------------ jobs
async function tick(ctx) {
    const due = await q("SELECT user_id FROM quarantines WHERE active AND until <= now()");
    for (const r of due.rows) await release(ctx, r.user_id).catch((e) => log.error("release", e));
    const bans = await q("SELECT user_id FROM temp_bans WHERE until <= now()");
    for (const r of bans.rows) {
        await ctx.guild.members.unban(r.user_id, "Temporary ban expired").catch(() => {});
        await q("DELETE FROM temp_bans WHERE user_id=$1", [r.user_id]);
        await ctx.send("log:mod", {
            embeds: [
                ctx
                    .embed(COLORS.green)
                    .setTitle("🔓 Temp ban expired")
                    .setDescription(`<@${r.user_id}> (${r.user_id})`),
            ],
        });
    }
}

// ------------------------------------------------------------------ commands
const securityCmd = new SlashCommandBuilder()
    .setName("security")
    .setDescription(`Turn ${BOT_NAME} security features on or off`)
    .setDefaultMemberPermissions(P.ManageGuild)
    .addSubcommand((s) => s.setName("status").setDescription("Show which security features are on"))
    .addSubcommand((s) =>
        s
            .setName("set")
            .setDescription("Turn a feature on or off")
            .addStringOption((o) =>
                o
                    .setName("feature")
                    .setDescription("Feature")
                    .setRequired(true)
                    .addChoices(
                        { name: "Anti-nuke", value: "antinuke" },
                        { name: "Anti-raid", value: "antiraid" },
                        { name: "Anti-spam", value: "antispam" },
                        { name: "Honeypot", value: "honeypot" },
                    ),
            )
            .addBooleanOption((o) => o.setName("enabled").setDescription("On or off").setRequired(true)),
    );

const quarantineCmd = new SlashCommandBuilder()
    .setName("quarantine")
    .setDescription("Quarantine a member")
    .setDefaultMemberPermissions(P.ModerateMembers)
    .addSubcommand((s) =>
        s
            .setName("add")
            .setDescription("Quarantine a member")
            .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
            .addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(true))
            .addIntegerOption((o) =>
                o
                    .setName("minutes")
                    .setDescription("Length in minutes (default: escalating, starting at 60)")
                    .setMinValue(1),
            ),
    )
    .addSubcommand((s) =>
        s
            .setName("remove")
            .setDescription("End a quarantine early")
            .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true)),
    );

export default {
    name: "security",
    async init(client, ctx) {
        setInterval(() => tick(ctx).catch((e) => log.error("security tick", e)), 60_000);
    },
    events: {
        guildAuditLogEntryCreate: onAudit,
        guildMemberAdd: onJoin,
        messageCreate: onMessage,
        guildMemberUpdate: onMemberUpdate,
    },
    commands: [
        {
            data: securityCmd,
            async run(i, ctx) {
                if (!ctx.canGrantAdmin(i.member))
                    return i.reply({
                        content: "Only Owner, Co-Owner or Manager can change security settings.",
                        flags: MessageFlags.Ephemeral,
                    });
                const cur = { ...DEFAULTS, ...(await getSetting("security", {})) };
                if (i.options.getSubcommand() === "set") {
                    cur[i.options.getString("feature")] = i.options.getBoolean("enabled");
                    await setSetting("security", cur);
                    await ctx.send("log:security", {
                        embeds: [
                            ctx
                                .embed(COLORS.orange)
                                .setTitle("⚙️ Security setting changed")
                                .setDescription(
                                    `${i.user} set **${i.options.getString("feature")}** to **${i.options.getBoolean("enabled") ? "ON" : "OFF"}**`,
                                ),
                        ],
                    });
                }
                const line = (k, n) => `${cur[k] ? "🟢" : "🔴"} **${n}**`;
                return i.reply({
                    flags: MessageFlags.Ephemeral,
                    embeds: [
                        ctx
                            .embed()
                            .setTitle("🛡️ Security")
                            .setDescription(
                                [
                                    line("antinuke", "Anti-nuke"),
                                    line("antiraid", "Anti-raid"),
                                    line("antispam", "Anti-spam"),
                                    line("honeypot", "Honeypot"),
                                ].join("\n"),
                            ),
                    ],
                });
            },
        },
        {
            data: quarantineCmd,
            async run(i, ctx) {
                if (ctx.staffLevel(i.member) < 3 && !ctx.isBypassed(i.member))
                    return i.reply({ content: "Admins and above can use this.", flags: MessageFlags.Ephemeral });
                const user = i.options.getUser("member");
                if (i.options.getSubcommand() === "remove") {
                    const ok = await release(ctx, user.id, `ended early by ${i.user}`);
                    return i.reply({
                        content: ok ? `🔓 Released ${user}.` : `${user} isn't quarantined.`,
                        flags: MessageFlags.Ephemeral,
                    });
                }
                const member = await ctx.guild.members.fetch(user.id).catch(() => null);
                if (!member) return i.reply({ content: "That user is not in the server.", flags: MessageFlags.Ephemeral });
                if (ctx.isBypassed(member))
                    return i.reply({ content: "That member has Bypass and cannot be quarantined.", flags: MessageFlags.Ephemeral });
                const res = await quarantine(ctx, member, i.options.getString("reason"), {
                    by: `${i.user}`,
                    minutes: i.options.getInteger("minutes"),
                });
                return i.reply({
                    content: `🔒 ${user} quarantined until <t:${Math.floor(res.until / 1000)}:f>.`,
                    flags: MessageFlags.Ephemeral,
                });
            },
        },
    ],
};
