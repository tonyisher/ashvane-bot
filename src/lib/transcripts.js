// Saves a channel's messages as a transcript (JSON in Postgres). The transcript website renders it
// to look like Discord. Shared format so other bots can use the same site.
import crypto from "node:crypto";
import { TRANSCRIPTS_URL } from "../config/env.js";
import { TRANSCRIPT_DAYS } from "../config/tickets.js";
import { q } from "./db.js";

export async function migrateTranscripts() {
    await q(`CREATE TABLE IF NOT EXISTS transcripts (
    token TEXT PRIMARY KEY, guild_id TEXT NOT NULL, ticket_id INT, title TEXT,
    data JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL)`);
}

const user = (u) =>
    u && {
        id: u.id,
        username: u.username,
        name: u.globalName || u.username,
        avatar: u.displayAvatarURL({ size: 128, extension: "png" }),
        bot: !!u.bot,
    };

function serialize(m, guild) {
    const member = m.member;
    const roleColor = member?.displayHexColor && member.displayHexColor !== "#000000" ? member.displayHexColor : null;
    return {
        id: m.id,
        ts: m.createdTimestamp,
        edited: m.editedTimestamp,
        type: m.type,
        author: { ...user(m.author), nick: member?.displayName, color: roleColor },
        content: m.content,
        // resolve mentions so the viewer can show @names
        mentions: {
            users: Object.fromEntries(
                m.mentions.users.map((u) => [
                    u.id,
                    guild.members.cache.get(u.id)?.displayName || u.globalName || u.username,
                ]),
            ),
            roles: Object.fromEntries(m.mentions.roles.map((r) => [r.id, { name: r.name, color: r.hexColor }])),
            channels: Object.fromEntries(m.mentions.channels.map((c) => [c.id, c.name])),
        },
        embeds: m.embeds.map((e) => e.toJSON()),
        attachments: m.attachments.map((a) => ({
            name: a.name,
            url: a.url,
            size: a.size,
            type: a.contentType,
            width: a.width,
            height: a.height,
        })),
        components: m.components.map((r) => r.toJSON()),
        stickers: m.stickers.map((s) => ({ name: s.name, url: s.url })),
        reactions: m.reactions.cache.map((r) => ({ emoji: r.emoji.toString(), count: r.count })),
        reply: m.reference?.messageId || null,
    };
}

/** Fetches every message (optionally only up to `untilId`) and stores a transcript. Returns { token, url, count, humanCount }. */
export async function createTranscript(channel, { ticketId = null, title, untilId = null, meta = {} } = {}) {
    const all = [];
    for (let before; ; ) {
        const batch = await channel.messages.fetch({ limit: 100, before });
        all.push(...batch.values());
        if (batch.size < 100) break;
        before = batch.last().id;
    }
    let msgs = all.reverse();
    if (untilId) {
        const idx = msgs.findIndex((m) => m.id === untilId);
        if (idx >= 0) msgs = msgs.slice(0, idx + 1);
    }
    const guild = channel.guild;
    const data = {
        version: 1,
        guild: {
            id: guild.id,
            name: guild.name,
            icon: guild.iconURL({ size: 128, extension: "png" }),
            invite: meta.invite || null,
        },
        channel: { id: channel.id, name: channel.name, topic: channel.topic },
        ticket: { id: ticketId, ...meta },
        createdAt: Date.now(),
        messages: msgs.map((m) => serialize(m, guild)),
    };
    const token = crypto.randomBytes(18).toString("base64url");
    await q(
        "INSERT INTO transcripts (token, guild_id, ticket_id, title, data, expires_at) VALUES ($1,$2,$3,$4,$5, now() + $6::interval)",
        [token, guild.id, ticketId, title || channel.name, JSON.stringify(data), `${TRANSCRIPT_DAYS} days`],
    );
    return {
        token,
        url: TRANSCRIPTS_URL ? `${TRANSCRIPTS_URL}/transcript/${token}` : null,
        count: msgs.length,
        humanCount: msgs.filter((m) => !m.author.bot).length,
    };
}

export async function purgeExpiredTranscripts() {
    await q("DELETE FROM transcripts WHERE expires_at < now()");
}
