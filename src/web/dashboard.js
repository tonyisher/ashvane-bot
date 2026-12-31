// Staff dashboard (mounted on DASHBOARD_URL host)
// Login: Discord OAuth (reuses the registered /verify/callback redirect). Staff only, re-checked on every request.
// Any staff: status, roster, guidebook, notes.  Admin+: post as bot, bot DMs, manage staff.
import { ChannelType, PermissionFlagsBits as P } from "discord.js";
import express from "express";
import crypto from "node:crypto";
import os from "node:os";
import { BOT_NAME, COMMUNITY_NAME } from "../config/brand.js";
import { DASHBOARD_URL } from "../config/env.js";
import { COLORS } from "../lib/context.js";
import { getSetting, q, setSetting } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { replyDm } from "../modules/dms.js";
import { musicStatus } from "../modules/music.js";
import { cookies, sessionSecret, sign, unsign } from "./server.js";

const BASE = () => DASHBOARD_URL;
const SESSION_H = 12;
const secure = () => (BASE().startsWith("https") ? "; Secure" : "");
const setCookie = (res, name, val, maxAgeS) =>
    res.append(
        "Set-Cookie",
        `${name}=${encodeURIComponent(val)}; Path=/; Max-Age=${maxAgeS}; HttpOnly; SameSite=Lax${secure()}`,
    );
const csrfFor = (sid) => crypto.createHmac("sha256", sessionSecret()).update(`csrf:${sid}`).digest("base64url");
const OAUTH = () => !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
const STARTED = Date.now();

// Staff roles the dashboard can hand out, lowest first. Roles with Administrator are never offered (only owners can).
const STAFF_KEYS = [
    "helper",
    "moderator",
    "admin",
    "developer",
    "manager",
    "tiertester",
    "partnermgr",
    "staff",
    "tester:SkyWars",
    "tester:Midfight",
    "tester:BedFight",
    "tester:BUHC",
    "tester:Nodebuff",
    "tester:SG",
];
const ROSTER_KEYS = [
    "owner",
    "coowner",
    "manager",
    "developer",
    "admin",
    "moderator",
    "helper",
    "tiertester",
    "partnermgr",
    "tester:SkyWars",
    "tester:Midfight",
    "tester:BedFight",
    "tester:BUHC",
    "tester:Nodebuff",
    "tester:SG",
];

const DEFAULT_GUIDE = {
    owner: "Server owner. Full control of everything.",
    coowner: "Runs the server with the owner. Full control.",
    manager: "Manages the staff team. Can create admin roles.",
    developer: "Builds and maintains the bots and website.",
    admin: "Senior staff. Handles appeals, admin tickets and staff applications.",
    moderator: "Keeps chat safe: warns, times out, kicks and bans.",
    helper: "Answers questions and handles support tickets. Can time out.",
    tiertester: "Leads the tier testers and checks results.",
    partnermgr: "Handles partnership requests.",
    staff: "Ping role for the whole staff team.",
    bypass: "Ignored by automod (trusted).",
    quarantined: "Given automatically when someone tries to give out Administrator. Strips access.",
    veteran: "Former staff, thanks for your work!",
    partner: "Owners of partnered servers.",
    creator: "Content creators (YouTube, TikTok, Twitch).",
    booster: "Boosts the server. 2 giveaway entries, ! ticket priority.",
    taguser: "Wears the server tag. Earns 1.5× XP.",
    vip: "VIP members.",
    level15: "Reached level 15. Can post in self-promotion.",
    level10: "Reached level 10.",
    level5: "Reached level 5.",
    member: "Verified member.",
    unverified: "Has not verified yet. Can only see #verify.",
    thumbmaker: "Makes thumbnails for the community.",
    "tester:SkyWars": "Tests players in SkyWars.",
    "tester:Midfight": "Tests players in Midfight.",
    "tester:BedFight": "Tests players in BedFight.",
    "tester:BUHC": "Tests players in Build UHC.",
    "tester:Nodebuff": "Tests players in Nodebuff.",
    "tester:SG": "Tests players in Survival Games.",
};

const hits = new Map();
const limited = (key, max, windowMs) => {
    const now = Date.now();
    const a = (hits.get(key) || []).filter((t) => now - t < windowMs);
    a.push(now);
    hits.set(key, a);
    return a.length > max;
};

export function dashboardRoutes(r, ctx) {
    const isAdmin = (m) => ctx.staffLevel(m) >= 3 || ctx.isBypassed(m);
    const highest = (m) => (ctx.isOwnerUser(m.id) ? Infinity : m.roles.highest.position);

    /** Role ids this staff member may give/take: below their own top role, never Administrator (unless they may grant admin). */
    function grantable(actor) {
        const out = [];
        for (const key of STAFF_KEYS) {
            const role = ctx.guild.roles.cache.get(ctx.role(key));
            if (!role || role.managed) continue;
            if (role.permissions.has(P.Administrator) && !ctx.canGrantAdmin(actor)) continue;
            if (role.position >= highest(actor)) continue;
            if (role.position >= ctx.guild.members.me.roles.highest.position) continue;
            out.push(role);
        }
        return out;
    }

    async function session(req) {
        const s = unsign(cookies(req).fm_dash);
        if (!s?.uid) return null;
        const member = await ctx.guild.members.fetch(s.uid).catch(() => null);
        if (!member || !ctx.isStaff(member)) return null;
        return { ...s, member, admin: isAdmin(member), csrf: csrfFor(s.sid) };
    }

    const auth =
        (needAdmin = false) =>
        async (req, res, next) => {
            const s = await session(req);
            if (!s) return res.status(401).json({ error: "Please log in again." });
            if (needAdmin && !s.admin) return res.status(403).json({ error: "Admins and above only." });
            if (req.method !== "GET") {
                const t = req.get("x-csrf") || "";
                if (t.length !== s.csrf.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(s.csrf)))
                    return res.status(403).json({ error: "Security check failed. Refresh the page." });
                if (limited(`dash:${s.uid}`, 60, 60_000)) return res.status(429).json({ error: "Slow down a little." });
            }
            req.s = s;
            next();
        };
    const wrap = (fn) => (req, res, next) =>
        Promise.resolve(fn(req, res)).catch((e) => {
            log.error("dashboard", e);
            // Do not leak internal error details (pg constraints, table names) to the browser.
            res.status(500).json({ error: "Something went wrong. Staff have been notified." });
        });
    const audit = (s, text) =>
        ctx.send("log:mod", {
            embeds: [
                ctx
                    .embed(COLORS.blue)
                    .setAuthor({
                        name: `Dashboard · ${s.member.user.username}`,
                        iconURL: s.member.displayAvatarURL(),
                    })
                    .setDescription(text),
            ],
        });
    const memberJson = (m) => ({
        id: m.id,
        name: m.displayName,
        username: m.user.username,
        avatar: m.displayAvatarURL({ size: 64, extension: "png" }),
        bot: m.user.bot,
        roles: m.roles.cache
            .filter((x) => x.id !== ctx.guild.id)
            .sort((a, b) => b.position - a.position)
            .map((x) => ({
                id: x.id,
                name: x.name,
                color: x.hexColor,
            })),
    });

    // ---------- pages ----------
    r.get("/dashboard/login", (req, res) => {
        if (!OAUTH())
            return res.status(503).type("html").send(shell(null, "Discord login is not configured on this server.")); // OAuth off (warned at startup)
        const state = crypto.randomBytes(16).toString("hex");
        res.append(
            "Set-Cookie",
            `fm_state=${encodeURIComponent(
                sign({
                    state,
                    next: "dash",
                    exp: Date.now() + 10 * 60_000,
                }),
            )}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${secure()}`,
        );
        const u = new URL("https://discord.com/oauth2/authorize");
        u.search = new URLSearchParams({
            client_id: process.env.DISCORD_CLIENT_ID,
            response_type: "code",
            redirect_uri: `${BASE()}/verify/callback`,
            scope: "identify",
            state,
            prompt: "none",
        });
        res.redirect(u.toString());
    });
    r.get("/dashboard/logout", (req, res) => {
        setCookie(res, "fm_dash", "", 0);
        res.redirect("/");
    });
    r.get("/dashboard", async (req, res) => {
        const s = await session(req);
        if (!s) {
            const had = !!cookies(req).fm_dash;
            setCookie(res, "fm_dash", "", 0);
            return res.type("html").send(shell(null, had ? "You need a staff role to use the dashboard." : null));
        }
        res.set(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' https://cdn.discordapp.com https://media.discordapp.net data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        );
        res.type("html").send(shell(s));
    });

    // ---------- API ----------
    const api = express.Router();
    api.use(express.json({ limit: "64kb" }));

    api.get(
        "/me",
        auth(),
        wrap(async (req, res) =>
            res.json({
                ...memberJson(req.s.member),
                admin: req.s.admin,
                level: ctx.staffLevel(req.s.member),
                canGrantAdmin: ctx.canGrantAdmin(req.s.member),
            }),
        ),
    );

    api.get(
        "/status",
        auth(),
        wrap(async (req, res) => {
            const one = async (sql) => Number((await q(sql)).rows[0]?.c ?? 0);
            const dbStart = Date.now();
            await q("SELECT 1");
            const dbMs = Date.now() - dbStart;
            const counting = await getSetting("counting");
            res.json({
                bot: {
                    tag: ctx.client.user.tag,
                    avatar: ctx.client.user.displayAvatarURL({ size: 128 }),
                    ping: ctx.client.ws.ping,
                    uptime: Date.now() - STARTED,
                    memory: process.memoryUsage().rss,
                    node: process.version,
                    commands: ctx.client.application?.commands.cache.size ?? null,
                    modules: ctx.modules || [],
                },
                server: {
                    name: ctx.guild.name,
                    icon: ctx.guild.iconURL({ size: 128 }),
                    members: ctx.guild.memberCount,
                    boosts: ctx.guild.premiumSubscriptionCount,
                    tier: ctx.guild.premiumTier,
                    roles: ctx.guild.roles.cache.size,
                    channels: ctx.guild.channels.cache.size,
                    emojis: ctx.guild.emojis.cache.size,
                },
                vps: {
                    load: os.loadavg()[0],
                    memUsed: os.totalmem() - os.freemem(),
                    memTotal: os.totalmem(),
                    uptime: os.uptime() * 1000,
                },
                services: { database: { ok: true, ms: dbMs }, music: musicStatus() },
                stats: {
                    openTickets: await one("SELECT COUNT(*) c FROM tickets WHERE status='open'"),
                    ticketsWeek: await one(
                        "SELECT COUNT(*) c FROM tickets WHERE created_at > now() - interval '7 days'",
                    ),
                    pendingApps: await one("SELECT COUNT(*) c FROM applications WHERE status='pending'"),
                    giveaways: await one("SELECT COUNT(*) c FROM giveaways WHERE NOT ended"),
                    verifiedToday: await one(
                        "SELECT COUNT(*) c FROM verifications WHERE verified_at > now() - interval '1 day'",
                    ),
                    tierTestsWeek: await one(
                        "SELECT COUNT(*) c FROM tier_results WHERE created_at > now() - interval '7 days'",
                    ),
                    unreadDms: await one(
                        "SELECT COUNT(DISTINCT user_id) c FROM bot_dms WHERE direction='in' AND NOT read",
                    ),
                    count: counting?.current ?? 0,
                },
            });
        }),
    );

    // roster
    api.get(
        "/staff",
        auth(),
        wrap(async (req, res) => {
            await ctx.guild.members.fetch();
            const groups = [];
            const seen = new Set();
            for (const key of ROSTER_KEYS) {
                const role = ctx.guild.roles.cache.get(ctx.role(key));
                if (!role) continue;
                const members = role.members.filter((m) => !m.user.bot).map(memberJson);
                groups.push({
                    key,
                    id: role.id,
                    name: role.name,
                    color: role.hexColor,
                    icon: role.iconURL({ size: 64 }),
                    members,
                });
                members.forEach((m) => seen.add(m.id));
            }
            res.json({
                groups,
                total: seen.size,
                grantable: grantable(req.s.member).map((x) => ({ id: x.id, name: x.name, color: x.hexColor })),
            });
        }),
    );
    api.get(
        "/members/search",
        auth(),
        wrap(async (req, res) => {
            const query = String(req.query.q || "")
                .trim()
                .slice(0, 32);
            if (!query) return res.json([]);
            const found = /^\d{17,20}$/.test(query)
                ? [await ctx.guild.members.fetch(query).catch(() => null)].filter(Boolean)
                : [
                      ...(
                          await ctx.guild.members.search({
                              query,
                              limit: 10,
                          })
                      ).values(),
                  ];
            res.json(found.map(memberJson));
        }),
    );
    api.post(
        "/staff/role",
        auth(true),
        wrap(async (req, res) => {
            const { userId, roleId, action, reason } = req.body || {};
            const actor = req.s.member;
            const role = grantable(actor).find((x) => x.id === roleId);
            if (!role) return res.status(403).json({ error: "You can't manage that role." });
            const target = await ctx.guild.members.fetch(String(userId)).catch(() => null);
            if (!target || target.user.bot) return res.status(404).json({ error: "Member not found." });
            if (target.id !== actor.id && highest(target) >= highest(actor))
                return res.status(403).json({ error: "You can only manage members below you." });
            const why = String(reason || "").slice(0, 300);
            if (action === "add") {
                if (target.roles.cache.has(role.id))
                    return res.json({ ok: true, note: "They already have that role." });
                await target.roles.add(role, `Dashboard: added by ${actor.user.username}${why ? ` (${why})` : ""}`);
                if (ctx.role("staff") && !target.roles.cache.has(ctx.role("staff")) && role.id !== ctx.role("staff"))
                    await target.roles.add(ctx.role("staff"), "Dashboard: new staff").catch(() => {});
                await ctx.send("staffroster", {
                    content: `${target}`,
                    embeds: [
                        ctx
                            .embed(COLORS.green)
                            .setTitle("👋 Welcome to the team!")
                            .setThumbnail(target.displayAvatarURL())
                            .setDescription(`Please welcome ${target} as our new **${role.name}**!`),
                    ],
                    allowedMentions: { users: [target.id] },
                });
                await ctx.send("staffchangelog", {
                    embeds: [
                        ctx
                            .embed(COLORS.green)
                            .setDescription(
                                `➕ ${target} was given **${role.name}** by ${actor}${why ? `\n**Reason:** ${why}` : ""}`,
                            ),
                    ],
                });
            } else if (action === "remove") {
                if (!target.roles.cache.has(role.id)) return res.json({ ok: true, note: "They don't have that role." });
                await target.roles.remove(
                    role,
                    `Dashboard: removed by ${actor.user.username}${why ? ` (${why})` : ""}`,
                );
                await ctx.send("staffchangelog", {
                    embeds: [
                        ctx
                            .embed(COLORS.red)
                            .setDescription(
                                `➖ **${role.name}** was removed from ${target} by ${actor}${why ? `\n**Reason:** ${why}` : ""}`,
                            ),
                    ],
                });
            } else return res.status(400).json({ error: "Unknown action." });
            await audit(
                req.s,
                `${action === "add" ? "Gave" : "Removed"} **${role.name}** ${action === "add" ? "to" : "from"} ${target}${why ? `\nReason: ${why}` : ""}`,
            );
            res.json({ ok: true });
        }),
    );

    // post as the bot
    api.get(
        "/channels",
        auth(true),
        wrap(async (req, res) => {
            const me = ctx.guild.members.me;
            const cats = new Map(
                ctx.guild.channels.cache.filter((c) => c.type === ChannelType.GuildCategory).map((c) => [c.id, c]),
            );
            const list = ctx.guild.channels.cache
                .filter(
                    (c) =>
                        [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type) &&
                        c.permissionsFor(me).has([P.ViewChannel, P.SendMessages]),
                )
                .sort(
                    (a, b) =>
                        (cats.get(a.parentId)?.position ?? -1) - (cats.get(b.parentId)?.position ?? -1) ||
                        a.position - b.position,
                )
                .map((c) => ({ id: c.id, name: c.name, category: cats.get(c.parentId)?.name || "" }));
            res.json(list);
        }),
    );
    api.post(
        "/post",
        auth(true),
        wrap(async (req, res) => {
            const b = req.body || {};
            const ch = ctx.guild.channels.cache.get(String(b.channelId));
            if (!ch?.isTextBased() || !ch.permissionsFor(ctx.guild.members.me).has(P.SendMessages))
                return res.status(400).json({ error: "Pick a channel the bot can post in." });
            if (!ch.permissionsFor(req.s.member).has(P.ViewChannel))
                return res.status(403).json({ error: "You can't see that channel yourself." });
            const content = String(b.content || "").slice(0, 2000);
            const e = b.embed || {};
            const hasEmbed = e.title || e.description || e.image;
            if (!content && !hasEmbed) return res.status(400).json({ error: "Write a message or an embed first." });
            const embeds = [];
            if (hasEmbed) {
                const em = ctx.embed(
                    /^#?[0-9a-f]{6}$/i.test(e.color || "")
                        ? Number.parseInt(e.color.replace("#", ""), 16)
                        : COLORS.brand,
                );
                if (e.title) em.setTitle(String(e.title).slice(0, 256));
                if (e.description) em.setDescription(String(e.description).slice(0, 4000));
                if (e.image && /^https:\/\/\S+$/.test(e.image)) em.setImage(e.image);
                if (e.thumbnail && /^https:\/\/\S+$/.test(e.thumbnail)) em.setThumbnail(e.thumbnail);
                embeds.push(em);
            }
            // @everyone/@here only for owners; role pings only if the staff member could ping them in Discord
            const allowEveryone = !!b.allowEveryone && ctx.canGrantAdmin(req.s.member);
            const roles = (b.pingRoles || []).filter((id) => {
                const role = ctx.guild.roles.cache.get(id);
                return role && (role.mentionable || ch.permissionsFor(req.s.member).has(P.MentionEveryone));
            });
            const msg = await ch.send({
                content: content || undefined,
                embeds,
                allowedMentions: { parse: allowEveryone ? ["everyone", "users"] : ["users"], roles },
            });
            await audit(
                req.s,
                `📢 Posted as ${BOT_NAME} in ${ch}: [jump](${msg.url})\n>>> ${(content || e.title || e.description || "").slice(0, 800)}`,
            );
            res.json({ ok: true, url: msg.url });
        }),
    );
    api.get(
        "/roles",
        auth(true),
        wrap(async (req, res) =>
            res.json(
                ctx.guild.roles.cache
                    .filter((x) => x.id !== ctx.guild.id && !x.managed)
                    .sort((a, b) => b.position - a.position)
                    .map((x) => ({
                        id: x.id,
                        name: x.name,
                        color: x.hexColor,
                        mentionable: x.mentionable,
                    })),
            ),
        ),
    );

    // bot DMs
    api.get(
        "/dms",
        auth(true),
        wrap(async (req, res) => {
            const rows = (
                await q(`SELECT DISTINCT
                               ON (user_id) user_id, username, avatar, content, direction, created_at,
                                   (SELECT COUNT (*) FROM bot_dms d2 WHERE d2.user_id=d.user_id AND d2.direction='in' AND NOT d2.read) AS unread
                               FROM bot_dms d
                               ORDER BY user_id, created_at DESC`)
            ).rows;
            rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
            res.json(rows.slice(0, 200));
        }),
    );
    api.get(
        "/dms/:uid",
        auth(true),
        wrap(async (req, res) => {
            if (!/^\d{17,20}$/.test(req.params.uid)) return res.status(400).json({ error: "Bad user." });
            const rows = (
                await q(
                    "SELECT id, direction, content, attachments, staff_id, created_at FROM bot_dms WHERE user_id=$1 ORDER BY created_at DESC LIMIT 200",
                    [req.params.uid],
                )
            ).rows.reverse();
            await q("UPDATE bot_dms SET read=TRUE WHERE user_id=$1 AND direction='in' AND NOT read", [req.params.uid]);
            const staffIds = [...new Set(rows.map((x) => x.staff_id).filter(Boolean))];
            const staff = Object.fromEntries(
                await Promise.all(
                    staffIds.map(async (id) => [
                        id,
                        (await ctx.guild.members.fetch(id).catch(() => null))?.displayName || "Staff",
                    ]),
                ),
            );
            const user = await ctx.client.users.fetch(req.params.uid).catch(() => null);
            const inServer = !!(await ctx.guild.members.fetch(req.params.uid).catch(() => null));
            res.json({
                user: user
                    ? {
                          id: user.id,
                          name: user.globalName || user.username,
                          username: user.username,
                          avatar: user.displayAvatarURL({ size: 64 }),
                          inServer,
                      }
                    : null,
                messages: rows.map((x) => ({ ...x, staff: x.staff_id ? staff[x.staff_id] : null })),
            });
        }),
    );
    api.post(
        "/dms/:uid",
        auth(true),
        wrap(async (req, res) => {
            const content = String(req.body?.content || "")
                .trim()
                .slice(0, 2000);
            if (!content || !/^\d{17,20}$/.test(req.params.uid))
                return res.status(400).json({ error: "Write a reply first." });
            try {
                await replyDm(ctx, req.params.uid, req.s.member, content);
            } catch (e) {
                return res
                    .status(400)
                    .json({
                        error:
                            e.code === 50007
                                ? "Their DMs are closed, so the reply couldn't be sent."
                                : "Couldn't send the reply.",
                    });
            }
            res.json({ ok: true });
        }),
    );

    // notes (any staff)
    api.get(
        "/notes",
        auth(),
        wrap(async (req, res) => {
            const about = req.query.user && /^\d{17,20}$/.test(req.query.user) ? req.query.user : null;
            const rows = (
                await q(
                    `SELECT *
                               FROM staff_notes
                               WHERE ${about ? "subject_id=$1" : "subject_id IS NULL"}
                               ORDER BY pinned DESC, created_at DESC LIMIT 200`,
                    about ? [about] : [],
                )
            ).rows;
            const ids = [...new Set(rows.flatMap((x) => [x.author_id, x.subject_id]).filter(Boolean))];
            const people = Object.fromEntries(
                await Promise.all(
                    ids.map(async (id) => {
                        const m = await ctx.guild.members.fetch(id).catch(() => null);
                        const u = m?.user || (await ctx.client.users.fetch(id).catch(() => null));
                        return [
                            id,
                            {
                                name: m?.displayName || u?.username || "Unknown",
                                avatar: (m || u)?.displayAvatarURL?.({ size: 64 }),
                            },
                        ];
                    }),
                ),
            );
            res.json(
                rows.map((x) => ({
                    ...x,
                    author: people[x.author_id],
                    subject: x.subject_id ? people[x.subject_id] : null,
                    mine: x.author_id === req.s.uid,
                })),
            );
        }),
    );
    api.get(
        "/notes/members",
        auth(),
        wrap(async (req, res) => {
            const rows = (
                await q(
                    "SELECT subject_id, COUNT(*) n, MAX(created_at) last FROM staff_notes WHERE subject_id IS NOT NULL GROUP BY subject_id ORDER BY last DESC LIMIT 100",
                )
            ).rows;
            res.json(
                await Promise.all(
                    rows.map(async (x) => {
                        const m = await ctx.guild.members.fetch(x.subject_id).catch(() => null);
                        const u = m?.user || (await ctx.client.users.fetch(x.subject_id).catch(() => null));
                        return {
                            id: x.subject_id,
                            n: Number(x.n),
                            last: x.last,
                            name: m?.displayName || u?.username || x.subject_id,
                            avatar: (m || u)?.displayAvatarURL?.({ size: 64 }),
                            inServer: !!m,
                        };
                    }),
                ),
            );
        }),
    );
    api.post(
        "/notes",
        auth(),
        wrap(async (req, res) => {
            const body = String(req.body?.body || "")
                .trim()
                .slice(0, 4000);
            const subject = req.body?.subjectId && /^\d{17,20}$/.test(req.body.subjectId) ? req.body.subjectId : null;
            if (!body) return res.status(400).json({ error: "The note is empty." });
            await q("INSERT INTO staff_notes (author_id, subject_id, body) VALUES ($1,$2,$3)", [
                req.s.uid,
                subject,
                body,
            ]);
            res.json({ ok: true });
        }),
    );
    api.post(
        "/notes/:id/pin",
        auth(),
        wrap(async (req, res) => {
            await q("UPDATE staff_notes SET pinned = NOT pinned WHERE id=$1", [Number(req.params.id)]);
            res.json({ ok: true });
        }),
    );
    api.delete(
        "/notes/:id",
        auth(),
        wrap(async (req, res) => {
            const r2 = await q("DELETE FROM staff_notes WHERE id=$1 AND (author_id=$2 OR $3) RETURNING id", [
                Number(req.params.id),
                req.s.uid,
                req.s.admin,
            ]);
            if (!r2.rowCount) return res.status(403).json({ error: "You can only delete your own notes." });
            res.json({ ok: true });
        }),
    );

    // role guidebook (any staff reads, admins edit)
    api.get(
        "/guidebook",
        auth(),
        wrap(async (req, res) => {
            const custom = (await getSetting("guidebook")) || {};
            const keyOf = Object.fromEntries(Object.entries(ctx.roles).map(([k, id]) => [id, k]));
            const roles = ctx.guild.roles.cache
                .filter((x) => x.id !== ctx.guild.id)
                .sort((a, b) => b.position - a.position)
                .map((x) => {
                    const key = keyOf[x.id];
                    const tier = x.name.match(/^([SABCD]) tier \((.+)\)$/i);
                    const auto = key
                        ? DEFAULT_GUIDE[key]
                        : tier
                          ? `${tier[1].toUpperCase()} tier in ${tier[2]}. Given automatically after a tier test.`
                          : x.managed
                            ? "Managed by an app or integration."
                            : "";
                    return {
                        id: x.id,
                        name: x.name,
                        color: x.hexColor,
                        icon: x.iconURL({ size: 64 }),
                        emoji: x.unicodeEmoji,
                        members: x.members.size,
                        hoist: x.hoist,
                        managed: x.managed,
                        admin: x.permissions.has(P.Administrator),
                        description: custom[x.id] ?? auto ?? "",
                    };
                });
            res.json(roles);
        }),
    );
    api.post(
        "/guidebook/:roleId",
        auth(true),
        wrap(async (req, res) => {
            if (!ctx.guild.roles.cache.has(req.params.roleId))
                return res.status(404).json({ error: "Role not found." });
            const custom = (await getSetting("guidebook")) || {};
            custom[req.params.roleId] = String(req.body?.description || "").slice(0, 500);
            await setSetting("guidebook", custom);
            res.json({ ok: true });
        }),
    );

    r.use("/dashboard/api", api);
}

/** After Discord login (shared /verify/callback): start a dashboard session. Returns true if handled. */
export function finishDashboardLogin(res, user) {
    const sid = crypto.randomBytes(16).toString("hex");
    setCookie(
        res,
        "fm_dash",
        sign({
            uid: user.id,
            name: user.global_name || user.username,
            sid,
            exp: Date.now() + SESSION_H * 3600e3,
        }),
        SESSION_H * 3600,
    );
    setCookie(res, "fm_state", "", 0);
    res.redirect("/dashboard");
}

export async function migrateDashboard() {
    await q(
        "CREATE TABLE IF NOT EXISTS staff_notes (id SERIAL PRIMARY KEY, author_id TEXT NOT NULL, subject_id TEXT, body TEXT NOT NULL, pinned BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now())",
    );
}

const esc = (s = "") =>
    String(s).replace(
        /[&<>"']/g,
        (c) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[c],
    );

function shell(s, error = null) {
    const v = STARTED.toString(36);
    if (!s) {
        return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Staff Dashboard · ${esc(COMMUNITY_NAME)}</title><link rel="stylesheet" href="/static/dashboard.css?v=${v}"></head>
<body class="login"><main class="login-card"><img src="/static/logo.png" alt="" class="login-logo"><h1>Staff Dashboard</h1><p>${esc(COMMUNITY_NAME)}</p>
${error ? `<p class="err">${esc(error)}</p>` : ""}<a class="btn btn-discord" href="/dashboard/login">Log in with Discord</a><small>Staff only. Your roles are checked every time you use it.</small></main></body></html>`;
    }
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta name="csrf" content="${esc(s.csrf)}"><title>Staff Dashboard · ${esc(COMMUNITY_NAME)}</title><link rel="stylesheet" href="/static/dashboard.css?v=${v}"></head>
<body><div id="app"></div><script>window.BOT_NAME=${JSON.stringify(BOT_NAME)};window.COMMUNITY_NAME=${JSON.stringify(COMMUNITY_NAME)};</script><script src="/static/dashboard.js?v=${v}"></script></body></html>`;
}
