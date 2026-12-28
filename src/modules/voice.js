// Join to Create voice channels + control panel.
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    ModalBuilder,
    PermissionFlagsBits as P,
    TextInputBuilder,
    TextInputStyle,
    UserSelectMenuBuilder,
    MessageFlags,
} from "discord.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { ensurePanel } from "../lib/panels.js";

const owners = new Map(); // channelId -> ownerId (mirrored in DB)

async function migrate() {
    await q(
        "CREATE TABLE IF NOT EXISTS temp_vcs (channel_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())",
    );
}

async function createFor(member, ctx) {
    const jtc = ctx.channel("jtc");
    const name = `🔊・${member.displayName}'s VC`.slice(0, 95);
    const vc = await ctx.guild.channels.create({
        name,
        type: ChannelType.GuildVoice,
        parent: jtc.parentId,
        permissionOverwrites: [
            ...jtc.parent.permissionOverwrites.cache.map((o) => ({
                id: o.id,
                allow: o.allow,
                deny: o.deny,
                type: o.type,
            })),
            { id: member.id, allow: [P.Connect, P.Speak, P.Stream, P.ViewChannel, P.UseVAD, P.PrioritySpeaker] },
        ],
        reason: `Join to Create for ${member.user.username}`,
    });
    owners.set(vc.id, member.id);
    await q(
        "INSERT INTO temp_vcs (channel_id, owner_id) VALUES ($1,$2) ON CONFLICT (channel_id) DO UPDATE SET owner_id=$2",
        [vc.id, member.id],
    );
    await member.voice.setChannel(vc).catch(async () => {
        await vc.delete().catch(() => {});
    });
    await vc
        .send({
            content: `${member}`,
            embeds: [
                ctx
                    .embed()
                    .setTitle("🔊 Your voice channel is ready")
                    .setDescription(
                        `Control it from ${ctx.channel("vccontrols")}: rename, lock, hide, set a limit, add or kick people, or transfer it.\nIt's deleted as soon as everyone leaves.`,
                    ),
            ],
        })
        .catch(() => {});
}

async function onVoice(oldS, newS, ctx) {
    if (newS.guild.id !== ctx.guild.id) return;
    if (newS.channelId && newS.channelId === ctx.channels.jtc && newS.member && !newS.member.user.bot)
        await createFor(newS.member, ctx);
    if (oldS.channelId && owners.has(oldS.channelId) && oldS.channelId !== newS.channelId) {
        const ch = oldS.channel || ctx.guild.channels.cache.get(oldS.channelId);
        if (ch && ch.members.filter((m) => !m.user.bot).size === 0) {
            owners.delete(ch.id);
            await q("DELETE FROM temp_vcs WHERE channel_id=$1", [ch.id]);
            await ch.delete("Join to Create: empty").catch(() => {});
        }
    }
}

// ---------- panel ----------
const btn = (id, label, emoji, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`vc:${id}`).setLabel(label).setEmoji(emoji).setStyle(style);
function panel(ctx) {
    return {
        embeds: [
            ctx
                .embed(COLORS.purple)
                .setTitle("🎛️ Voice Channel Controls")
                .setDescription(
                    [
                        `Join ${ctx.channel("jtc") ?? "**Join to Create**"} to get your own voice channel, then use these buttons while you're in it.`,
                        "",
                        "✏️ **Rename** · 🔒 **Lock** / 🔓 **Unlock** · 🙈 **Hide** / 👁️ **Unhide**",
                        "👥 **Limit**: max people · ✅ **Permit**: let someone in · 👢 **Kick**: remove someone",
                        "👑 **Transfer**: give it to someone else · 🙋 **Claim**: take it if the owner left · 🗑️ **Delete**",
                        "",
                        "-# Staff can manage any channel.",
                    ].join("\n"),
                ),
        ],
        components: [
            new ActionRowBuilder().addComponents(
                btn("rename", "Rename", "✏️"),
                btn("lock", "Lock", "🔒"),
                btn("unlock", "Unlock", "🔓"),
                btn("hide", "Hide", "🙈"),
                btn("unhide", "Unhide", "👁️"),
            ),
            new ActionRowBuilder().addComponents(
                btn("limit", "Limit", "👥"),
                btn("permit", "Permit", "✅"),
                btn("kick", "Kick", "👢"),
                btn("transfer", "Transfer", "👑"),
                btn("claim", "Claim", "🙋"),
            ),
            new ActionRowBuilder().addComponents(btn("delete", "Delete", "🗑️", ButtonStyle.Danger)),
        ],
    };
}

// Returns the temp VC the user may control, or replies with an error.
async function myVc(i, ctx, { allowNonOwner = false } = {}) {
    const ch = i.member.voice?.channel;
    if (!ch || !owners.has(ch.id)) {
        await i.reply({ content: "Join your **Join to Create** channel first.", flags: MessageFlags.Ephemeral });
        return null;
    }
    const isOwner = owners.get(ch.id) === i.user.id;
    if (!isOwner && !allowNonOwner && ctx.staffLevel(i.member) < 2 && !ctx.isBypassed(i.member)) {
        await i.reply({ content: `Only the owner (<@${owners.get(ch.id)}>) can do that.`, flags: MessageFlags.Ephemeral });
        return null;
    }
    return ch;
}
const publicRoles = (ctx) => [ctx.guild.id, ctx.role("member")].filter(Boolean);
const ok = (i, text) =>
    i.replied || i.deferred
        ? i.followUp({ content: text, flags: MessageFlags.Ephemeral })
        : i.reply({ content: text, flags: MessageFlags.Ephemeral });
const userPick = (id, ph) => ({
    content: ph,
    flags: MessageFlags.Ephemeral,
    components: [
        new ActionRowBuilder().addComponents(
            new UserSelectMenuBuilder().setCustomId(`vcsel:${id}`).setPlaceholder(ph).setMaxValues(1),
        ),
    ],
});

const buttons = {
    async vc(i, ctx, action) {
        if (action === "claim") {
            const ch = await myVc(i, ctx, { allowNonOwner: true });
            if (!ch) return;
            if (ch.members.has(owners.get(ch.id))) return ok(i, "The owner is still in the channel.");
            owners.set(ch.id, i.user.id);
            await q("UPDATE temp_vcs SET owner_id=$2 WHERE channel_id=$1", [ch.id, i.user.id]);
            return ok(i, "🙋 You now own this channel.");
        }
        const ch = await myVc(i, ctx);
        if (!ch) return;
        switch (action) {
            case "rename":
                return i.showModal(
                    new ModalBuilder()
                        .setCustomId("vcm:rename")
                        .setTitle("Rename your VC")
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId("name")
                                    .setLabel("New name")
                                    .setStyle(TextInputStyle.Short)
                                    .setMaxLength(80)
                                    .setRequired(true),
                            ),
                        ),
                );
            case "limit":
                return i.showModal(
                    new ModalBuilder()
                        .setCustomId("vcm:limit")
                        .setTitle("User limit")
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId("n")
                                    .setLabel("Max people (0 = no limit, up to 99)")
                                    .setStyle(TextInputStyle.Short)
                                    .setMaxLength(2)
                                    .setRequired(true),
                            ),
                        ),
                );
            case "lock":
                for (const r of publicRoles(ctx)) await ch.permissionOverwrites.edit(r, { Connect: false });
                return ok(i, "🔒 Locked. Only people you permit can join.");
            case "unlock":
                for (const r of publicRoles(ctx)) await ch.permissionOverwrites.edit(r, { Connect: null });
                return ok(i, "🔓 Unlocked.");
            case "hide":
                for (const r of publicRoles(ctx)) await ch.permissionOverwrites.edit(r, { ViewChannel: false });
                return ok(i, "🙈 Hidden.");
            case "unhide":
                for (const r of publicRoles(ctx)) await ch.permissionOverwrites.edit(r, { ViewChannel: null });
                return ok(i, "👁️ Visible again.");
            case "permit":
                return i.reply(userPick("permit", "Who can join?"));
            case "kick":
                return i.reply(userPick("kick", "Who should be removed?"));
            case "transfer":
                return i.reply(userPick("transfer", "Give the channel to…"));
            case "delete":
                owners.delete(ch.id);
                await q("DELETE FROM temp_vcs WHERE channel_id=$1", [ch.id]);
                await ok(i, "🗑️ Deleted.");
                return ch.delete("Deleted by owner").catch(() => {});
        }
    },
};
const selects = {
    async vcsel(i, ctx, action) {
        const ch = await myVc(i, ctx);
        if (!ch) return;
        const target = i.members.first() || (await ctx.guild.members.fetch(i.values[0]).catch(() => null));
        if (!target) return ok(i, "Member not found.");
        if (action === "permit") {
            await ch.permissionOverwrites.edit(target.id, { Connect: true, ViewChannel: true });
            return i.update({ content: `✅ ${target} can now join.`, components: [] });
        }
        if (action === "kick") {
            if (ctx.isStaff(target) && !ctx.isStaff(i.member))
                return i.update({ content: "You can't kick staff from a channel.", components: [] });
            await ch.permissionOverwrites.edit(target.id, { Connect: false });
            if (target.voice.channelId === ch.id)
                await target.voice.disconnect("Kicked from VC by owner").catch(() => {});
            return i.update({ content: `👢 ${target} was removed and can't rejoin.`, components: [] });
        }
        if (action === "transfer") {
            if (target.voice.channelId !== ch.id)
                return i.update({ content: "They need to be in your channel.", components: [] });
            owners.set(ch.id, target.id);
            await q("UPDATE temp_vcs SET owner_id=$2 WHERE channel_id=$1", [ch.id, target.id]);
            return i.update({ content: `👑 ${target} now owns the channel.`, components: [] });
        }
    },
};
const modals = {
    async vcm(i, ctx, action) {
        const ch = await myVc(i, ctx);
        if (!ch) return;
        if (action === "rename") {
            await ch.setName(i.fields.getTextInputValue("name"));
            return ok(i, "✏️ Renamed.");
        }
        if (action === "limit") {
            const n = Math.max(0, Math.min(99, parseInt(i.fields.getTextInputValue("n"), 10) || 0));
            await ch.setUserLimit(n);
            return ok(i, n ? `👥 Limit set to ${n}.` : "👥 No limit.");
        }
    },
};

export default {
    name: "voice",
    async init(client, ctx) {
        await migrate();
        // reload owners; clean up empty leftovers from before a restart
        for (const r of (await q("SELECT * FROM temp_vcs")).rows) {
            const ch = ctx.guild.channels.cache.get(r.channel_id);
            if (!ch) {
                await q("DELETE FROM temp_vcs WHERE channel_id=$1", [r.channel_id]);
                continue;
            }
            if (ch.members.filter((m) => !m.user.bot).size === 0) {
                await ch.delete("Join to Create: empty after restart").catch(() => {});
                await q("DELETE FROM temp_vcs WHERE channel_id=$1", [r.channel_id]);
                continue;
            }
            owners.set(r.channel_id, r.owner_id);
        }
        await ensurePanel(ctx, "vccontrols", "vccontrols", panel(ctx));
    },
    events: { voiceStateUpdate: onVoice },
    buttons,
    selects,
    modals,
};
