// Music through the bot's own Lavalink (127.0.0.1:2334). YouTube links or search, playlists, queue, loop, shuffle, volume.
// Now-playing message has buttons. Leaves after 3 minutes alone or idle.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, MessageFlags } from "discord.js";
import { Connectors, Shoukaku } from "shoukaku";
import { COLORS } from "../lib/context.js";
import { log } from "../lib/logger.js";

const IDLE_MS = 180_000;
const MAX_QUEUE = 200;
let shoukaku = null;
/** guildId -> { player, queue: Track[], current, loop: 'off'|'track'|'queue', volume, text, voiceId, npMsg, idleTimer } */
const states = new Map();

export function musicStatus() {
    const node = shoukaku && [...shoukaku.nodes.values()][0];
    return {
        ok: node?.state === 1,
        players: states.size,
        playing: [...states.values()]
            .filter((s) => s.current)
            .map((s) => ({ title: s.current.info.title, channel: s.voiceId, queue: s.queue.length })),
    };
}

const fmt = (ms) => {
    if (!ms || ms > 864e5) return "LIVE";
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};
const title = (t) => `[${t.info.title.slice(0, 80)}](${t.info.uri})`;

function controls(st) {
    const b = (id, emoji, style = ButtonStyle.Secondary) =>
        new ButtonBuilder().setCustomId(`mu:${id}`).setEmoji(emoji).setStyle(style);
    return [
        new ActionRowBuilder().addComponents(
            b("pause", st.player?.paused ? "▶️" : "⏸️", ButtonStyle.Primary),
            b("skip", "⏭️"),
            b("stop", "⏹️", ButtonStyle.Danger),
            b(
                "loop",
                st.loop === "track" ? "🔂" : "🔁",
                st.loop === "off" ? ButtonStyle.Secondary : ButtonStyle.Success,
            ),
            b("shuffle", "🔀"),
        ),
    ];
}
function npEmbed(ctx, st) {
    const t = st.current;
    return ctx
        .embed(COLORS.purple)
        .setAuthor({ name: st.player?.paused ? "⏸️ Paused" : "🎵 Now playing" })
        .setDescription(`**${title(t)}**\nby ${t.info.author}`)
        .setThumbnail(t.info.artworkUrl || null)
        .addFields(
            { name: "Length", value: fmt(t.info.length), inline: true },
            { name: "Requested by", value: `<@${t.requester}>`, inline: true },
            { name: "Up next", value: st.queue[0] ? title(st.queue[0]) : "Nothing", inline: true },
        )
        .setFooter({ text: `Volume ${st.volume}% · Loop ${st.loop} · ${st.queue.length} in queue` });
}

async function updateNp(ctx, st, fresh = false) {
    if (!st.current) return;
    const payload = { embeds: [npEmbed(ctx, st)], components: controls(st) };
    if (!fresh && st.npMsg) {
        const ok = await st.npMsg
            .edit(payload)
            .then(() => true)
            .catch(() => false);
        if (ok) return;
    }
    await st.npMsg?.delete().catch(() => {});
    st.npMsg = await st.text?.send(payload).catch(() => null);
}

function armIdle(ctx, guildId) {
    const st = states.get(guildId);
    if (!st) return;
    clearTimeout(st.idleTimer);
    st.idleTimer = setTimeout(
        () => destroy(ctx, guildId, "👋 Left the voice channel because nothing was playing."),
        IDLE_MS,
    );
}

async function destroy(ctx, guildId, note) {
    const st = states.get(guildId);
    if (!st) return;
    states.delete(guildId);
    clearTimeout(st.idleTimer);
    clearTimeout(st.aloneTimer);
    await shoukaku?.leaveVoiceChannel(guildId).catch(() => {});
    await st.npMsg?.edit({ components: [] }).catch(() => {});
    if (note) await st.text?.send({ embeds: [ctx.embed(COLORS.grey).setDescription(note)] }).catch(() => {});
}

async function playNext(ctx, guildId) {
    const st = states.get(guildId);
    if (!st) return;
    if (st.current && st.loop === "queue") st.queue.push(st.current);
    const next = st.loop === "track" && st.current ? st.current : st.queue.shift();
    st.current = next || null;
    if (!next) {
        await st.npMsg?.edit({ components: [] }).catch(() => {});
        st.npMsg = null;
        return armIdle(ctx, guildId);
    }
    clearTimeout(st.idleTimer);
    await st.player.playTrack({ track: { encoded: next.encoded } });
    await updateNp(ctx, st, true);
}

async function getState(ctx, i) {
    const vc = i.member.voice?.channel;
    if (!vc) return { error: "🔇 Join a voice channel first." };
    let st = states.get(i.guildId);
    if (st && st.voiceId !== vc.id) return { error: `🎵 I'm already playing in <#${st.voiceId}>. Join that channel.` };
    if (st) return { st };
    const musicVcs = ["music1", "music2", "music3"]
        .map((k) => ctx.channels[k])
        .filter((id) => id && ctx.guild.channels.cache.has(id));
    if (musicVcs.length && !musicVcs.includes(vc.id))
        return { error: `🎵 Music only works in ${musicVcs.map((id) => `<#${id}>`).join(", ")}.` };
    if (!shoukaku || ![...shoukaku.nodes.values()].some((n) => n.state === 1))
        return { error: "⚠️ The music server is offline right now. Try again in a minute." };
    const me = i.guild.members.me;
    if (!vc.permissionsFor(me).has(["Connect", "Speak"])) return { error: `❌ I can't join or speak in ${vc}.` };
    const player = await shoukaku.joinVoiceChannel({ guildId: i.guildId, channelId: vc.id, shardId: 0, deaf: true });
    st = { player, queue: [], current: null, loop: "off", volume: 60, text: i.channel, voiceId: vc.id, npMsg: null };
    await player.setGlobalVolume(st.volume);
    player.on("end", (e) => {
        if (e.reason !== "replaced") playNext(ctx, i.guildId).catch((x) => log.error("music next", x));
    });
    player.on("exception", (e) => {
        st.text
            ?.send(
                `⚠️ Couldn't play **${st.current?.info.title ?? "that track"}**: ${e.exception?.message ?? "unknown error"}. Skipping.`,
            )
            .catch(() => {});
    });
    player.on("stuck", () => playNext(ctx, i.guildId).catch(() => {}));
    player.on("closed", () => destroy(ctx, i.guildId, null));
    states.set(i.guildId, st);
    return { st };
}

async function resolve(query) {
    const node = shoukaku.getIdealNode();
    const id = /^https?:\/\//.test(query) ? query : `ytsearch:${query}`;
    return node.rest.resolve(id);
}

const needSame = (i) => {
    const st = states.get(i.guildId);
    if (!st) return { error: "Nothing is playing." };
    if (i.member.voice?.channelId !== st.voiceId) return { error: `Join <#${st.voiceId}> to control the music.` };
    return { st };
};
const isDj = (ctx, m) => ctx.isStaff(m);

async function doAction(i, ctx, action, arg) {
    const { st, error } = needSame(i);
    if (error) return error;
    const requesterOnly =
        ["skip", "stop"].includes(action) && !isDj(ctx, i.member) && st.current?.requester !== i.user.id;
    if (requesterOnly) {
        const humans = i.guild.channels.cache.get(st.voiceId)?.members.filter((m) => !m.user.bot).size ?? 0;
        if (humans > 2) return "❌ Only the person who requested this song or staff can do that.";
    }
    switch (action) {
        case "pause":
            await st.player.setPaused(!st.player.paused);
            await updateNp(ctx, st);
            return st.player.paused ? "⏸️ Paused." : "▶️ Resumed.";
        case "skip": {
            const t = st.current;
            if (st.loop === "track") st.loop = "off";
            await st.player.stopTrack();
            return t ? `⏭️ Skipped **${t.info.title}**.` : "Skipped.";
        }
        case "stop":
            await destroy(ctx, i.guildId, `⏹️ Music stopped by ${i.user}.`);
            return "⏹️ Stopped and left the channel.";
        case "loop":
            st.loop = arg || { off: "queue", queue: "track", track: "off" }[st.loop];
            await updateNp(ctx, st);
            return `🔁 Loop: **${st.loop}**.`;
        case "shuffle":
            for (let k = st.queue.length - 1; k > 0; k--) {
                const j = Math.floor(Math.random() * (k + 1));
                [st.queue[k], st.queue[j]] = [st.queue[j], st.queue[k]];
            }
            await updateNp(ctx, st);
            return `🔀 Shuffled ${st.queue.length} songs.`;
        default:
            return "Unknown action.";
    }
}

const buttons = {
    async mu(i, ctx, action) {
        const r = await doAction(i, ctx, action);
        return i.reply({ content: r, flags: MessageFlags.Ephemeral });
    },
};

const cmd = (name, desc, build = (s) => s) => build(new SlashCommandBuilder().setName(name).setDescription(desc));
const commands = [
    {
        data: cmd("play", "Play a song or playlist (YouTube link or search)", (s) =>
            s.addStringOption((o) => o.setName("song").setDescription("Song name or link").setRequired(true)),
        ),
        async run(i, ctx) {
            await i.deferReply();
            const { st, error } = await getState(ctx, i);
            if (error) return i.editReply(error);
            const res = await resolve(i.options.getString("song")).catch(() => null);
            if (!res || res.loadType === "empty" || res.loadType === "error") {
                if (!st.current) armIdle(ctx, i.guildId);
                return i.editReply(`❌ Nothing found${res?.loadType === "error" ? ` (${res.data?.message})` : ""}.`);
            }
            let tracks =
                res.loadType === "playlist" ? res.data.tracks : res.loadType === "search" ? [res.data[0]] : [res.data];
            tracks = tracks.slice(0, MAX_QUEUE - st.queue.length).map((t) => ({ ...t, requester: i.user.id }));
            if (!tracks.length) return i.editReply(`❌ The queue is full (${MAX_QUEUE} songs).`);
            st.queue.push(...tracks);
            st.text = i.channel;
            const msg =
                res.loadType === "playlist"
                    ? `📃 Added **${tracks.length}** songs from **${res.data.info.name}**.`
                    : `➕ Added ${title(tracks[0])} (${fmt(tracks[0].info.length)}).`;
            if (!st.current) await playNext(ctx, i.guildId);
            else await updateNp(ctx, st);
            return i.editReply({
                content: st.current === tracks[0] ? `🎵 Playing ${title(tracks[0])}` : msg,
                flags: 4 /* suppress embeds */,
            });
        },
    },
    {
        data: cmd("skip", "Skip the current song"),
        async run(i, ctx) {
            return i.reply(await doAction(i, ctx, "skip"));
        },
    },
    {
        data: cmd("stop", "Stop the music and leave"),
        async run(i, ctx) {
            return i.reply(await doAction(i, ctx, "stop"));
        },
    },
    {
        data: cmd("pause", "Pause or resume"),
        async run(i, ctx) {
            return i.reply(await doAction(i, ctx, "pause"));
        },
    },
    {
        data: cmd("shuffle", "Shuffle the queue"),
        async run(i, ctx) {
            return i.reply(await doAction(i, ctx, "shuffle"));
        },
    },
    {
        data: cmd("loop", "Loop the song or the queue", (s) =>
            s.addStringOption((o) =>
                o
                    .setName("mode")
                    .setDescription("Loop mode")
                    .setRequired(true)
                    .addChoices(
                        { name: "Off", value: "off" },
                        { name: "Song", value: "track" },
                        { name: "Queue", value: "queue" },
                    ),
            ),
        ),
        async run(i, ctx) {
            return i.reply(await doAction(i, ctx, "loop", i.options.getString("mode")));
        },
    },
    {
        data: cmd("volume", "Set the volume (1-150)", (s) =>
            s.addIntegerOption((o) =>
                o.setName("percent").setDescription("1-150").setMinValue(1).setMaxValue(150).setRequired(true),
            ),
        ),
        async run(i, ctx) {
            const { st, error } = needSame(i);
            if (error) return i.reply({ content: error, flags: MessageFlags.Ephemeral });
            st.volume = i.options.getInteger("percent");
            await st.player.setGlobalVolume(st.volume);
            await updateNp(ctx, st);
            return i.reply(`🔊 Volume set to **${st.volume}%**.`);
        },
    },
    {
        data: cmd("queue", "Show the music queue"),
        async run(i, ctx) {
            const st = states.get(i.guildId);
            if (!st?.current) return i.reply({ content: "Nothing is playing.", flags: MessageFlags.Ephemeral });
            const lines = st.queue
                .slice(0, 15)
                .map((t, n) => `**${n + 1}.** ${title(t)} · ${fmt(t.info.length)} · <@${t.requester}>`);
            return i.reply({
                allowedMentions: { parse: [] },
                embeds: [
                    ctx
                        .embed(COLORS.purple)
                        .setTitle("🎶 Queue")
                        .setDescription(
                            `**Now:** ${title(st.current)}\n\n${lines.join("\n") || "Queue is empty."}${st.queue.length > 15 ? `\n…and ${st.queue.length - 15} more` : ""}`,
                        ),
                ],
            });
        },
    },
    {
        data: cmd("unqueue", "Remove a song from the queue", (s) =>
            s.addIntegerOption((o) =>
                o.setName("position").setDescription("Number from /queue").setMinValue(1).setRequired(true),
            ),
        ),
        async run(i, ctx) {
            const { st, error } = needSame(i);
            if (error) return i.reply({ content: error, flags: MessageFlags.Ephemeral });
            const n = i.options.getInteger("position") - 1;
            const t = st.queue[n];
            if (!t) return i.reply({ content: "No song at that position.", flags: MessageFlags.Ephemeral });
            if (t.requester !== i.user.id && !isDj(ctx, i.member))
                return i.reply({ content: "You can only remove your own songs.", flags: MessageFlags.Ephemeral });
            st.queue.splice(n, 1);
            await updateNp(ctx, st);
            return i.reply(`🗑️ Removed **${t.info.title}**.`);
        },
    },
    {
        data: cmd("nowplaying", "Show the current song"),
        async run(i, ctx) {
            const st = states.get(i.guildId);
            if (!st?.current) return i.reply({ content: "Nothing is playing.", flags: MessageFlags.Ephemeral });
            return i.reply({ embeds: [npEmbed(ctx, st)], allowedMentions: { parse: [] } });
        },
    },
];

function onVoice(oldS, newS, ctx) {
    const st = states.get(newS.guild.id);
    if (!st) return;
    if (newS.id === ctx.client.user.id && !newS.channelId) return destroy(ctx, newS.guild.id, null); // kicked / disconnected
    if (newS.id === ctx.client.user.id && newS.channelId && newS.channelId !== st.voiceId) st.voiceId = newS.channelId; // dragged
    const ch = newS.guild.channels.cache.get(st.voiceId);
    const humans = ch?.members.filter((m) => !m.user.bot).size ?? 0;
    clearTimeout(st.aloneTimer);
    if (humans === 0)
        st.aloneTimer = setTimeout(
            () => destroy(ctx, newS.guild.id, "👋 Left because everyone left the voice channel."),
            IDLE_MS,
        );
}

export default {
    name: "music",
    /** Runs before login: shoukaku must see the client's ready event. */
    setup(client) {
        const pw = process.env.LAVALINK_PASSWORD;
        if (!pw) {
            log.warn("music: LAVALINK_PASSWORD not set; music disabled");
            return;
        }
        shoukaku = new Shoukaku(
            new Connectors.DiscordJS(client),
            [
                {
                    name: "main",
                    url: `${process.env.LAVALINK_HOST || "127.0.0.1"}:${process.env.LAVALINK_PORT || 2334}`,
                    auth: pw,
                },
            ],
            { moveOnDisconnect: false, resume: false, reconnectTries: 1000, reconnectInterval: 10, restTimeout: 15 },
        );
        shoukaku.on("ready", (name) => log.info(`Lavalink ${name} connected`));
        shoukaku.on("error", (name, e) => log.warn(`Lavalink ${name}: ${e?.message ?? e}`));
    },
    events: { voiceStateUpdate: (o, n, ctx) => onVoice(o, n, ctx) },
    buttons,
    commands,
};
