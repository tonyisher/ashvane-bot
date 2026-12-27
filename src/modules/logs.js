// Structured logs: join/leave, member changes, messages, voice, server changes, bans.
import { AuditLogEvent as A, ChannelType } from "discord.js";
import { COLORS } from "../lib/context.js";

const DAY = 86_400_000;
const t = (ms, style = "F") => `<t:${Math.floor(ms / 1000)}:${style}>`;
const rel = (ms) => t(ms, "R");
const clip = (s, n = 1000) => (!s ? "*(empty)*" : s.length > n ? s.slice(0, n - 1) + "…" : s);
const userLine = (u) => `${u} · \`${u.username}\` · ${u.id}`;
const ours = (g, ctx) => g?.id === ctx.guild.id;

async function executorOf(ctx, type, targetId) {
    const logs = await ctx.guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
    const e = logs?.entries.find((x) => x.targetId === targetId && Date.now() - x.createdTimestamp < 15_000);
    return e?.executor ?? null;
}

// ---------------- join / leave ----------------
async function onJoin(m, ctx) {
    if (!ours(m.guild, ctx)) return;
    const age = Date.now() - m.user.createdTimestamp;
    const newAcc = age < 7 * DAY;
    const defaultAvatar = !m.user.avatar;
    const e = ctx
        .embed(newAcc ? COLORS.orange : COLORS.green)
        .setAuthor({ name: `${m.user.username} joined`, iconURL: m.user.displayAvatarURL() })
        .setTitle("📥 Member Joined")
        .setThumbnail(m.user.displayAvatarURL({ size: 256 }))
        .setDescription(`${m} is member **#${m.guild.memberCount}**`)
        .addFields(
            { name: "User", value: userLine(m.user) },
            { name: "Account created", value: `${t(m.user.createdTimestamp)} (${rel(m.user.createdTimestamp)})` },
            { name: "Risk of bot", value: newAcc ? "⚠️ **Yes** (account is under 7 days old)" : "No", inline: true },
            { name: "Default avatar", value: defaultAvatar ? "⚠️ Yes" : "No", inline: true },
            { name: "Bot account", value: m.user.bot ? "Yes" : "No", inline: true },
        );
    await ctx.send("log:joinleave", { embeds: [e] });
}

async function onLeave(m, ctx) {
    if (!ours(m.guild, ctx)) return;
    const roles = m.roles?.cache?.filter((r) => r.id !== m.guild.id).map((r) => `${r}`) || [];
    const e = ctx
        .embed(COLORS.red)
        .setAuthor({ name: `${m.user.username} left`, iconURL: m.user.displayAvatarURL() })
        .setTitle("📤 Member Left")
        .setThumbnail(m.user.displayAvatarURL({ size: 256 }))
        .setDescription(`${m.user} left. The server now has **${m.guild.memberCount}** members.`)
        .addFields(
            { name: "User", value: userLine(m.user) },
            {
                name: "Joined",
                value: m.joinedTimestamp ? `${t(m.joinedTimestamp)} (${rel(m.joinedTimestamp)})` : "Unknown",
                inline: true,
            },
            { name: "Account created", value: rel(m.user.createdTimestamp), inline: true },
            { name: `Roles (${roles.length})`, value: clip(roles.join(" "), 1000) || "None" },
        );
    await ctx.send("log:joinleave", { embeds: [e] });
}

// ---------------- member changes ----------------
async function onMemberUpdate(o, n, ctx) {
    if (!ours(n.guild, ctx)) return;
    const base = () =>
        ctx
            .embed(COLORS.blue)
            .setAuthor({ name: n.user.username, iconURL: n.displayAvatarURL() })
            .setThumbnail(n.displayAvatarURL({ size: 256 }));
    if (o.nickname !== n.nickname) {
        await ctx.send("log:member", {
            embeds: [
                base()
                    .setTitle("✏️ Nickname changed")
                    .addFields(
                        { name: "Member", value: userLine(n.user) },
                        { name: "Before", value: o.nickname || "*(none)*", inline: true },
                        { name: "After", value: n.nickname || "*(none)*", inline: true },
                    ),
            ],
        });
    }
    const added = n.roles.cache.filter((r) => !o.roles.cache.has(r.id));
    const removed = o.roles.cache.filter((r) => !n.roles.cache.has(r.id));
    if (added.size || removed.size) {
        const by = await executorOf(ctx, A.MemberRoleUpdate, n.id);
        const e = base()
            .setTitle("🎭 Roles updated")
            .addFields({ name: "Member", value: userLine(n.user) });
        if (added.size) e.addFields({ name: "➕ Added", value: clip(added.map((r) => `${r}`).join(" ")) });
        if (removed.size) e.addFields({ name: "➖ Removed", value: clip(removed.map((r) => `${r}`).join(" ")) });
        if (by) e.addFields({ name: "By", value: `${by}` });
        await ctx.send("log:member", { embeds: [e] });
    }
    if (o.avatar !== n.avatar) {
        await ctx.send("log:member", {
            embeds: [
                base()
                    .setTitle("🖼️ Server avatar changed")
                    .setDescription(userLine(n.user))
                    .setImage(n.displayAvatarURL({ size: 512 })),
            ],
        });
    }
    if (o.communicationDisabledUntilTimestamp !== n.communicationDisabledUntilTimestamp) {
        const until = n.communicationDisabledUntilTimestamp;
        const by = await executorOf(ctx, A.MemberUpdate, n.id);
        await ctx.send("log:mod", {
            embeds: [
                ctx
                    .embed(until && until > Date.now() ? COLORS.orange : COLORS.green)
                    .setTitle(until && until > Date.now() ? "⏱️ Timed out" : "✅ Timeout removed")
                    .addFields(
                        { name: "Member", value: userLine(n.user) },
                        ...(until && until > Date.now()
                            ? [{ name: "Until", value: `${t(until)} (${rel(until)})` }]
                            : []),
                        ...(by ? [{ name: "By", value: `${by}` }] : []),
                    ),
            ],
        });
    }
}

async function onUserUpdate(o, n, ctx) {
    const member = await ctx.guild.members.fetch(n.id).catch(() => null);
    if (!member) return;
    const base = () => ctx.embed(COLORS.blue).setAuthor({ name: n.username, iconURL: n.displayAvatarURL() });
    if (o.username !== n.username)
        await ctx.send("log:member", {
            embeds: [
                base()
                    .setTitle("🪪 Username changed")
                    .addFields(
                        { name: "Member", value: `${n} · ${n.id}` },
                        { name: "Before", value: `\`${o.username}\``, inline: true },
                        { name: "After", value: `\`${n.username}\``, inline: true },
                    ),
            ],
        });
    if (o.globalName !== n.globalName)
        await ctx.send("log:member", {
            embeds: [
                base()
                    .setTitle("🏷️ Display name changed")
                    .addFields(
                        { name: "Member", value: `${n} · ${n.id}` },
                        { name: "Before", value: o.globalName || "*(none)*", inline: true },
                        { name: "After", value: n.globalName || "*(none)*", inline: true },
                    ),
            ],
        });
    if (o.avatar !== n.avatar)
        await ctx.send("log:member", {
            embeds: [
                base()
                    .setTitle("🖼️ Avatar changed")
                    .setDescription(`${n} · ${n.id}`)
                    .setThumbnail(o.displayAvatarURL({ size: 256 }))
                    .setImage(n.displayAvatarURL({ size: 512 }))
                    .setFooter({ text: "Small: before · Large: after" }),
            ],
        });
}

// ---------------- messages ----------------
async function onDelete(msg, ctx) {
    if (!ours(msg.guild, ctx) || msg.author?.bot || msg.channelId === ctx.channels.honeypot) return;
    if (!msg.author)
        return ctx.send("log:message", {
            embeds: [
                ctx
                    .embed(COLORS.red)
                    .setTitle("🗑️ Message deleted")
                    .setDescription(`In <#${msg.channelId}> (message wasn't cached, content unknown)`),
            ],
        });
    const by = await executorOf(ctx, A.MessageDelete, msg.author.id);
    const e = ctx
        .embed(COLORS.red)
        .setAuthor({ name: msg.author.username, iconURL: msg.author.displayAvatarURL() })
        .setTitle("🗑️ Message deleted")
        .addFields(
            { name: "Author", value: userLine(msg.author) },
            { name: "Channel", value: `${msg.channel}`, inline: true },
            { name: "Sent", value: rel(msg.createdTimestamp), inline: true },
            { name: "Content", value: clip(msg.content) },
        );
    if (msg.attachments.size)
        e.addFields({ name: "Attachments", value: clip(msg.attachments.map((a) => a.name).join(", ")) });
    if (by) e.addFields({ name: "Deleted by", value: `${by}` });
    await ctx.send("log:message", { embeds: [e] });
}
async function onEdit(o, n, ctx) {
    if (!ours(n.guild, ctx) || n.author?.bot || o.content === n.content || o.content == null) return;
    await ctx.send("log:message", {
        embeds: [
            ctx
                .embed(COLORS.orange)
                .setAuthor({ name: n.author.username, iconURL: n.author.displayAvatarURL() })
                .setTitle("✏️ Message edited")
                .setDescription(`[Jump to message](${n.url})`)
                .addFields(
                    { name: "Author", value: userLine(n.author) },
                    { name: "Channel", value: `${n.channel}` },
                    { name: "Before", value: clip(o.content) },
                    { name: "After", value: clip(n.content) },
                ),
        ],
    });
}
async function onBulk(msgs, channel, ctx) {
    if (!ours(channel.guild, ctx)) return;
    const lines = [...msgs.values()]
        .reverse()
        .filter((m) => m.author)
        .map((m) => `[${m.author.username}] ${m.content}`)
        .join("\n");
    await ctx.send("log:message", {
        embeds: [
            ctx.embed(COLORS.red).setTitle(`🧹 ${msgs.size} messages bulk-deleted`).setDescription(`In ${channel}`),
        ],
        files: lines ? [{ attachment: Buffer.from(lines), name: "deleted-messages.txt" }] : [],
    });
}

// ---------------- voice ----------------
async function onVoice(o, n, ctx) {
    if (!ours(n.guild, ctx) || n.member?.user.bot) return;
    const u = n.member.user;
    let title, desc, color;
    if (!o.channelId && n.channelId) {
        title = "🔊 Joined voice";
        desc = `${n.channel}`;
        color = COLORS.green;
    } else if (o.channelId && !n.channelId) {
        title = "🔇 Left voice";
        desc = `${o.channel}`;
        color = COLORS.red;
    } else if (o.channelId !== n.channelId) {
        title = "🔀 Moved voice";
        desc = `${o.channel} → ${n.channel}`;
        color = COLORS.blue;
    } else return;
    await ctx.send("log:voice", {
        embeds: [
            ctx
                .embed(color)
                .setAuthor({ name: u.username, iconURL: u.displayAvatarURL() })
                .setTitle(title)
                .setDescription(`${u} · ${desc}`),
        ],
    });
}

// ---------------- server ----------------
async function server(ctx, title, color, fields, type, targetId) {
    const by = type ? await executorOf(ctx, type, targetId) : null;
    const e = ctx
        .embed(color)
        .setTitle(title)
        .addFields(...fields);
    if (by) e.addFields({ name: "By", value: `${by} · ${by.id}` });
    await ctx.send("log:server", { embeds: [e] });
}
const chType = (c) =>
    ({
        [ChannelType.GuildText]: "Text",
        [ChannelType.GuildVoice]: "Voice",
        [ChannelType.GuildCategory]: "Category",
        [ChannelType.GuildForum]: "Forum",
        [ChannelType.GuildAnnouncement]: "Announcement",
    })[c.type] || "Channel";

const events = {
    guildMemberAdd: onJoin,
    guildMemberRemove: onLeave,
    guildMemberUpdate: onMemberUpdate,
    userUpdate: onUserUpdate,
    messageDelete: onDelete,
    messageUpdate: onEdit,
    messageDeleteBulk: onBulk,
    voiceStateUpdate: onVoice,
    guildBanAdd: async (ban, ctx) => {
        if (!ours(ban.guild, ctx)) return;
        const by = await executorOf(ctx, A.MemberBanAdd, ban.user.id);
        await ctx.send("log:mod", {
            embeds: [
                ctx
                    .embed(COLORS.red)
                    .setTitle("🔨 Banned")
                    .setThumbnail(ban.user.displayAvatarURL())
                    .addFields(
                        { name: "User", value: userLine(ban.user) },
                        { name: "Reason", value: ban.reason || "*(none)*" },
                        ...(by ? [{ name: "By", value: `${by}` }] : []),
                    ),
            ],
        });
    },
    guildBanRemove: async (ban, ctx) => {
        if (!ours(ban.guild, ctx)) return;
        await ctx.send("log:mod", {
            embeds: [
                ctx
                    .embed(COLORS.green)
                    .setTitle("🔓 Unbanned")
                    .addFields({ name: "User", value: userLine(ban.user) }),
            ],
        });
    },
    channelCreate: (c, ctx) =>
        ours(c.guild, ctx) &&
        server(
            ctx,
            `➕ ${chType(c)} channel created`,
            COLORS.green,
            [{ name: "Channel", value: `${c} (\`${c.name}\`)` }],
            A.ChannelCreate,
            c.id,
        ),
    channelDelete: (c, ctx) =>
        ours(c.guild, ctx) &&
        server(
            ctx,
            `➖ ${chType(c)} channel deleted`,
            COLORS.red,
            [{ name: "Channel", value: `\`${c.name}\` · ${c.id}` }],
            A.ChannelDelete,
            c.id,
        ),
    channelUpdate: (o, n, ctx) => {
        if (!ours(n.guild, ctx)) return;
        const f = [];
        if (o.name !== n.name) f.push({ name: "Name", value: `\`${o.name}\` → \`${n.name}\`` });
        if (o.topic !== n.topic) f.push({ name: "Topic", value: `${clip(o.topic, 400)} → ${clip(n.topic, 400)}` });
        if (o.rateLimitPerUser !== n.rateLimitPerUser)
            f.push({ name: "Slowmode", value: `${o.rateLimitPerUser || 0}s → ${n.rateLimitPerUser || 0}s` });
        if (!o.permissionOverwrites.cache.equals(n.permissionOverwrites.cache))
            f.push({ name: "Permissions", value: "Permission overwrites changed" });
        if (!f.length || (n.id === ctx.channels.honeypot && f.length === 1 && f[0].name === "Name")) return;
        return server(
            ctx,
            "⚙️ Channel updated",
            COLORS.blue,
            [{ name: "Channel", value: `${n}` }, ...f],
            A.ChannelUpdate,
            n.id,
        );
    },
    roleCreate: (r, ctx) =>
        ours(r.guild, ctx) &&
        server(
            ctx,
            "➕ Role created",
            COLORS.green,
            [{ name: "Role", value: `${r} (\`${r.name}\`)` }],
            A.RoleCreate,
            r.id,
        ),
    roleDelete: (r, ctx) =>
        ours(r.guild, ctx) &&
        server(
            ctx,
            "➖ Role deleted",
            COLORS.red,
            [{ name: "Role", value: `\`${r.name}\` · ${r.id}` }],
            A.RoleDelete,
            r.id,
        ),
    roleUpdate: (o, n, ctx) => {
        if (!ours(n.guild, ctx)) return;
        const f = [];
        if (o.name !== n.name) f.push({ name: "Name", value: `\`${o.name}\` → \`${n.name}\`` });
        if (o.color !== n.color) f.push({ name: "Colour", value: `${o.hexColor} → ${n.hexColor}` });
        if (o.permissions.bitfield !== n.permissions.bitfield) {
            const add = n.permissions.toArray().filter((p) => !o.permissions.has(p));
            const rem = o.permissions.toArray().filter((p) => !n.permissions.has(p));
            if (add.length) f.push({ name: "Permissions added", value: clip(add.join(", ")) });
            if (rem.length) f.push({ name: "Permissions removed", value: clip(rem.join(", ")) });
        }
        if (!f.length) return;
        return server(ctx, "⚙️ Role updated", COLORS.blue, [{ name: "Role", value: `${n}` }, ...f], A.RoleUpdate, n.id);
    },
    emojiCreate: (e, ctx) =>
        ours(e.guild, ctx) &&
        server(
            ctx,
            "😀 Emoji added",
            COLORS.green,
            [{ name: "Emoji", value: `${e} \`:${e.name}:\`` }],
            A.EmojiCreate,
            e.id,
        ),
    emojiDelete: (e, ctx) =>
        ours(e.guild, ctx) &&
        server(ctx, "🗑️ Emoji deleted", COLORS.red, [{ name: "Emoji", value: `\`:${e.name}:\`` }], A.EmojiDelete, e.id),
    guildUpdate: (o, n, ctx) => {
        if (!ours(n, ctx)) return;
        const f = [];
        if (o.name !== n.name) f.push({ name: "Name", value: `${o.name} → ${n.name}` });
        if (o.icon !== n.icon) f.push({ name: "Icon", value: "Server icon changed" });
        if (o.banner !== n.banner) f.push({ name: "Banner", value: "Server banner changed" });
        if (o.vanityURLCode !== n.vanityURLCode)
            f.push({ name: "Vanity URL", value: `${o.vanityURLCode || "none"} → ${n.vanityURLCode || "none"}` });
        if (o.verificationLevel !== n.verificationLevel)
            f.push({ name: "Verification level", value: `${o.verificationLevel} → ${n.verificationLevel}` });
        if (f.length) return server(ctx, "⚙️ Server settings changed", COLORS.purple, f, A.GuildUpdate, n.id);
    },
    inviteCreate: (inv, ctx) =>
        ours(inv.guild, ctx) &&
        server(ctx, "🔗 Invite created", COLORS.grey, [
            { name: "Code", value: `discord.gg/${inv.code}`, inline: true },
            { name: "By", value: `${inv.inviter ?? "unknown"}`, inline: true },
            { name: "Expires", value: inv.expiresTimestamp ? rel(inv.expiresTimestamp) : "Never", inline: true },
        ]),
};

export default { name: "logs", events };
