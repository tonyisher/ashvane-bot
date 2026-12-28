// Tier test results: tester picks the tier, rates the player in a pop-up, the bot makes the result image,
// gives the tier role (Capitano's "S tier (skywars)" roles), posts in #testing-results and DMs the player.
import {
    ActionRowBuilder,
    AttachmentBuilder,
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
import { GAME_MODES } from "../config/roles.js";
import { BRAND, brandGradient, createCanvas, fitText, img, rr } from "../lib/canvas.js";
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { ensurePanel } from "../lib/panels.js";
import { canHandle, closeTicket, getByChannel } from "./tickets.js";

// Mobile standard: High / Mid / Low inside each letter. Roles only exist per letter.
export const TIER_LADDER = ["S", "A", "B", "C", "D"].flatMap((l) =>
    ["High", "Mid", "Low"].map((v) => ({ label: `${v} ${l} Tier`, letter: l })),
);
const LETTER_COLOR = { S: "#8B5A2B", A: "#22C55E", B: "#7DD3FC", C: "#1E4FBF", D: "#F2DC7A" };
const MODE_ALIAS = {
    SkyWars: ["skywars", "sw"],
    Midfight: ["midfight", "midf"],
    BedFight: ["bedfight", "bedf"],
    BUHC: ["build uhc", "buhc"],
    Nodebuff: ["nodebuff", "node"],
    SG: ["sg"],
};
const SKILLS = ["Aim", "Movement", "Combos", "Strategy", "Consistency"];

async function migrate() {
    await q(`CREATE TABLE IF NOT EXISTS tier_results (id SERIAL PRIMARY KEY, user_id TEXT NOT NULL, mode TEXT NOT NULL, tier TEXT NOT NULL,
    tester_id TEXT NOT NULL, ign TEXT, tester_ign TEXT, score TEXT, ratings INT[], notes TEXT, ticket_id INT, created_at TIMESTAMPTZ DEFAULT now())`);
}

/** Capitano's tier roles for a mode, e.g. "S tier (skywars)", matched loosely. */
function tierRoles(ctx, mode) {
    const names = MODE_ALIAS[mode] || [mode.toLowerCase()];
    const out = {};
    for (const r of ctx.guild.roles.cache.values()) {
        const m = r.name
            .trim()
            .toLowerCase()
            .match(/^([sabcd]) tier \((.+)\)$/);
        if (m && names.includes(m[2].trim())) out[m[1].toUpperCase()] = r;
    }
    return out;
}

// ---------- skins ----------
async function skinFor(ign) {
    try {
        const x = await fetch(`https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(ign)}`, {
            signal: AbortSignal.timeout(6000),
        }).then((r) => r.json());
        if (x.xuid) {
            const s = await fetch(`https://api.geysermc.org/v2/skin/${x.xuid}`, {
                signal: AbortSignal.timeout(6000),
            }).then((r) => r.json());
            if (s.texture_id) {
                const i = await img(`https://textures.minecraft.net/texture/${s.texture_id}`);
                if (i) return i;
            }
        }
    } catch {
        /* fall through */
    }
    return (
        (await img(`https://mc-heads.net/skin/${encodeURIComponent(ign)}`)) ||
        img("https://mc-heads.net/skin/MHF_Steve")
    );
}

/** Front view of a Minecraft skin (64×64 or legacy 64×32), drawn pixel-sharp. */
function drawBody(c, skin, x, y, scale, flip = false) {
    if (!skin) return;
    c.imageSmoothingEnabled = false;
    const legacy = skin.height === 32;
    const part = (sx, sy, w, h, dx, dy) =>
        c.drawImage(skin, sx, sy, w, h, x + dx * scale, y + dy * scale, w * scale, h * scale);
    part(8, 8, 8, 8, 4, 0);
    part(40, 8, 8, 8, 4, 0); // head + hat
    part(20, 20, 8, 12, 4, 8); // body
    part(44, 20, 4, 12, 0, 8); // right arm
    part(4, 20, 4, 12, 4, 20); // right leg
    if (legacy) {
        part(44, 20, 4, 12, 12, 8);
        part(4, 20, 4, 12, 8, 20);
    } else {
        part(36, 52, 4, 12, 12, 8);
        part(20, 52, 4, 12, 8, 20);
        part(20, 36, 8, 12, 4, 8);
        part(44, 36, 4, 12, 0, 8);
        part(52, 52, 4, 12, 12, 8);
        part(4, 36, 4, 12, 4, 20);
        part(4, 52, 4, 12, 8, 20);
    }
    c.imageSmoothingEnabled = true;
}

function nameTag(c, text, cx, y) {
    c.font = '22px "Pixel"';
    const w = c.measureText(text).width + 24;
    c.fillStyle = "rgba(0,0,0,.55)";
    c.fillRect(cx - w / 2, y - 30, w, 40);
    c.fillStyle = "#FFFFFF";
    c.textAlign = "center";
    c.fillText(text, cx, y);
    c.textAlign = "left";
}

export async function resultImage({ playerIgn, testerIgn, playerScore, testerScore, mode, tier, ratings }) {
    const W = 1200,
        H = 720;
    const cv = createCanvas(W, H);
    const c = cv.getContext("2d");
    c.fillStyle = BRAND.bg;
    rr(c, 0, 0, W, H, 30);
    c.fill();
    const g = c.createRadialGradient(W / 2, 0, 20, W / 2, 0, 700);
    g.addColorStop(0, "rgba(176,38,255,.35)");
    g.addColorStop(1, "rgba(176,38,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    const playerWon = playerScore >= testerScore;
    const [winner, loser] = playerWon ? [playerIgn, testerIgn] : [testerIgn, playerIgn];
    const [ws, ls] = await Promise.all([skinFor(winner), skinFor(loser)]);
    // winner on the left, loser on the right
    drawBody(c, ws, 90, 150, 14);
    nameTag(c, winner, 90 + 8 * 14, 130);
    drawBody(c, ls, W - 90 - 16 * 14, 150, 14);
    nameTag(c, loser, W - 90 - 8 * 14, 130);
    c.font = '22px "Lato Black"';
    c.textAlign = "center";
    c.fillStyle = "#4ade80";
    c.fillText("WINNER", 90 + 8 * 14, 650);
    c.fillStyle = "#f87171";
    c.fillText("LOSER", W - 90 - 8 * 14, 650);
    // middle: tier + score + chart
    const mx = W / 2;
    c.fillStyle = BRAND.muted;
    c.font = '24px "Lato Bold"';
    c.fillText(`${mode.toUpperCase()} TIER TEST`, mx, 80);
    const tierCol = LETTER_COLOR[tier.letter];
    c.fillStyle = tierCol;
    fitText(c, tier.label, 400, 58, "Lato Black");
    c.fillText(tier.label, mx, 150);
    c.fillStyle = BRAND.text;
    c.font = '40px "Lato Black"';
    c.fillText(`${Math.max(playerScore, testerScore)} - ${Math.min(playerScore, testerScore)}`, mx, 210);
    c.fillStyle = BRAND.panel;
    rr(c, mx - 210, 240, 420, 400, 22);
    c.fill();
    c.textAlign = "left";
    ratings.forEach((v, n) => {
        const y = 285 + n * 72;
        c.fillStyle = BRAND.text;
        c.font = '22px "Lato Bold"';
        c.fillText(SKILLS[n], mx - 185, y);
        c.textAlign = "right";
        c.fillText(`${v}/10`, mx + 185, y);
        c.textAlign = "left";
        c.fillStyle = "#2a2840";
        rr(c, mx - 185, y + 14, 370, 18, 9);
        c.fill();
        c.fillStyle = brandGradient(c, mx - 185, 0, mx + 185, 0);
        rr(c, mx - 185, y + 14, Math.max(18, (370 * v) / 10), 18, 9);
        c.fill();
    });
    c.textAlign = "center";
    c.fillStyle = BRAND.muted;
    c.font = '20px "Lato"';
    c.fillText(`Player: ${playerIgn}  ·  Tester: ${testerIgn}`, mx, 690);
    return new AttachmentBuilder(await cv.encode("png"), { name: "tier-result.png" });
}

// ---------- interactions ----------
async function ticketOr(i) {
    const t = await getByChannel(i.channelId);
    if (!t || t.type !== "tiertest") {
        await i.reply({ content: "Use this inside a tier test ticket.", flags: MessageFlags.Ephemeral });
        return null;
    }
    return t;
}
const pending = new Map(); // tester id -> chosen tier index

const buttons = {
    async tt(i, ctx, action, ...args) {
        if (action === "result") {
            const t = await ticketOr(i);
            if (!t) return;
            if (!canHandle(ctx, i.member, t))
                return i.reply({ content: "Only tier testers can give results.", flags: MessageFlags.Ephemeral });
            return i.reply({
                flags: MessageFlags.Ephemeral,
                content: `🏆 Which tier did <@${t.opener_id}> earn in **${t.mode}**?`,
                components: [
                    new ActionRowBuilder().addComponents(
                        new StringSelectMenuBuilder()
                            .setCustomId("tts:tier")
                            .setPlaceholder("Choose the tier")
                            .addOptions(TIER_LADDER.map((x, n) => ({ label: x.label, value: String(n) }))),
                    ),
                ],
            });
        }
        if (action === "close") {
            const t = await ticketOr(i);
            if (!t) return;
            if (!canHandle(ctx, i.member, t))
                return i.reply({ content: "Only staff can close this.", flags: MessageFlags.Ephemeral });
            await i.reply({ content: "🔒 Closing…", flags: MessageFlags.Ephemeral });
            return closeTicket(ctx, t, i.user, "Tier test finished");
        }
    },
};
const selects = {
    async tts(i, ctx) {
        const t = await ticketOr(i);
        if (!t) return;
        pending.set(i.user.id, Number(i.values[0]));
        const ign = t.data?.answers?.ign || "";
        const field = (id, label, opts = {}) =>
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId(id)
                    .setLabel(label)
                    .setStyle(opts.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
                    .setRequired(opts.required !== false)
                    .setMaxLength(opts.max || 100)
                    .setValue(opts.value || "")
                    .setPlaceholder(opts.ph || ""),
            );
        return i.showModal(
            new ModalBuilder()
                .setCustomId("ttm:submit")
                .setTitle(`${TIER_LADDER[Number(i.values[0])].label} · ${t.mode}`.slice(0, 45))
                .addComponents(
                    field("player", "Player IGN", { value: ign.slice(0, 32), max: 32 }),
                    field("tester", "Your IGN (tester)", { max: 32 }),
                    field("score", "Score: player - tester", { ph: "e.g. 3-2", max: 10 }),
                    field("ratings", "Aim, Movement, Combos, Strategy, Consistency", {
                        ph: "1-10 each, e.g. 8 7 9 6 8",
                        max: 30,
                    }),
                    field("notes", "Notes for the player (optional)", { long: true, required: false, max: 500 }),
                ),
        );
    },
};
const modals = {
    async ttm(i, ctx) {
        const t = await ticketOr(i);
        if (!t) return;
        const tierIdx = pending.get(i.user.id);
        if (tierIdx === undefined) return i.reply({ content: "Please press **Give Result** again.", flags: MessageFlags.Ephemeral });
        const tier = TIER_LADDER[tierIdx];
        const get = (k) => i.fields.getTextInputValue(k).trim();
        const sc = get("score").match(/(\d+)\s*[-:]\s*(\d+)/);
        const ratings = (get("ratings").match(/\d+/g) || []).map(Number);
        if (!sc) return i.reply({ content: "❌ Score must look like `3-2` (player first).", flags: MessageFlags.Ephemeral });
        if (ratings.length !== 5 || ratings.some((n) => n < 1 || n > 10))
            return i.reply({ content: "❌ Give exactly 5 ratings from 1 to 10, like `8 7 9 6 8`.", flags: MessageFlags.Ephemeral });
        await i.deferReply();
        pending.delete(i.user.id);
        const data = {
            playerIgn: get("player"),
            testerIgn: get("tester"),
            playerScore: Number(sc[1]),
            testerScore: Number(sc[2]),
            mode: t.mode,
            tier,
            ratings,
        };
        const notes = get("notes");
        const image = await resultImage(data);
        // roles: give the letter role for this mode, take away the others
        const member = await ctx.guild.members.fetch(t.opener_id).catch(() => null);
        const roles = tierRoles(ctx, t.mode);
        const give = roles[tier.letter];
        if (member) {
            const remove = Object.values(roles)
                .filter((r) => r.id !== give?.id && member.roles.cache.has(r.id))
                .map((r) => r.id);
            if (remove.length) await member.roles.remove(remove, "New tier result").catch(() => {});
            if (give) await member.roles.add(give.id, `Tier test: ${tier.label} ${t.mode}`).catch(() => {});
        }
        await q(
            "INSERT INTO tier_results (user_id, mode, tier, tester_id, ign, tester_ign, score, ratings, notes, ticket_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
            [
                t.opener_id,
                t.mode,
                tier.label,
                i.user.id,
                data.playerIgn,
                data.testerIgn,
                `${data.playerScore}-${data.testerScore}`,
                ratings,
                notes || null,
                t.id,
            ],
        );
        await q("UPDATE tickets SET data = data || '{\"tested\": true}'::jsonb WHERE id=$1", [t.id]);
        const embed = () =>
            ctx
                .embed(Number.parseInt(LETTER_COLOR[tier.letter].slice(1), 16))
                .setTitle(`🏆 ${t.mode}: ${tier.label}`)
                .setDescription(
                    [
                        `**Player:** <@${t.opener_id}> (${data.playerIgn})`,
                        `**Tester:** ${i.user} (${data.testerIgn})`,
                        `**Score:** ${data.playerScore}-${data.testerScore}`,
                        give ? `**Role:** ${give}` : "",
                        notes ? `\n**Notes:** ${notes}` : "",
                    ]
                        .filter(Boolean)
                        .join("\n"),
                )
                .setImage("attachment://tier-result.png");
        const posted = await ctx.send("results", {
            content: `<@${t.opener_id}>`,
            embeds: [embed()],
            files: [image],
            allowedMentions: { users: [t.opener_id] },
        });
        if (member)
            await member
                .send({
                    embeds: [embed().setFooter({ text: `${COMMUNITY_NAME} · You can retest this mode in 24 hours` })],
                    files: [image],
                })
                .catch(() => {});
        await i.editReply({
            content: `✅ Result posted${posted ? ` in ${posted.channel}` : ""}.${give ? "" : `\n⚠️ No "${tier.letter} tier (${t.mode})" role found, so no role was given.`}`,
            embeds: [embed()],
            files: [image],
            components: [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("tt:close")
                        .setLabel("Close ticket")
                        .setEmoji("🔒")
                        .setStyle(ButtonStyle.Danger),
                ),
            ],
        });
    },
};

const commands = [
    {
        data: new SlashCommandBuilder()
            .setName("tiers")
            .setDescription("Show someone's tier results")
            .addUserOption((o) => o.setName("member").setDescription("Member")),
        async run(i, ctx) {
            const u = i.options.getUser("member") || i.user;
            const rows = (
                await q(
                    "SELECT DISTINCT ON (mode) mode, tier, created_at FROM tier_results WHERE user_id=$1 ORDER BY mode, created_at DESC",
                    [u.id],
                )
            ).rows;
            const lines = GAME_MODES.map((m) => {
                const r = rows.find((x) => x.mode === m);
                return `**${m}:** ${r ? `${r.tier} · <t:${Math.floor(new Date(r.created_at) / 1000)}:R>` : "Not tested"}`;
            });
            return i.reply({
                embeds: [
                    ctx
                        .embed(COLORS.brand)
                        .setAuthor({ name: `${u.displayName ?? u.username}'s tiers`, iconURL: u.displayAvatarURL() })
                        .setDescription(lines.join("\n")),
                ],
            });
        },
    },
];

// Live queue in #queue-list: open tier test tickets per mode, oldest first (boosters first).
let lastQueue = "";
async function refreshQueue(ctx) {
    const rows = (
        await q(
            "SELECT id, opener_id, mode, claimed_by, booster, created_at, channel_id, data FROM tickets WHERE type='tiertest' AND status='open' ORDER BY booster DESC, created_at",
        )
    ).rows;
    const fields = GAME_MODES.map((m) => {
        const list = rows.filter((r) => r.mode === m);
        return {
            name: `${m} · ${list.length} waiting`,
            inline: false,
            value:
                list
                    .slice(0, 10)
                    .map(
                        (r, n) =>
                            `**${n + 1}.** <@${r.opener_id}>${r.booster ? " 💎" : ""} · <t:${Math.floor(new Date(r.created_at) / 1000)}:R>${r.claimed_by ? ` · testing with <@${r.claimed_by}>` : ""}${r.data?.scheduled ? ` · 🗓️ ${String(r.data.scheduled).slice(0, 40)}` : ""}`,
                    )
                    .join("\n") + (list.length > 10 ? `\n…and ${list.length - 10} more` : "") || "Nobody waiting",
        };
    });
    const key = JSON.stringify(fields);
    if (key === lastQueue) return;
    lastQueue = key;
    await ensurePanel(ctx, "tierqueue", "queue", {
        allowedMentions: { parse: [] },
        embeds: [
            ctx
                .embed(0x22e4ff)
                .setTitle("🎟️ Tier test queue")
                .setDescription(
                    `${rows.length} player${rows.length === 1 ? "" : "s"} waiting. Open a **Tier Test** ticket in ${ctx.channel("tickets") ?? "#tickets"} to join the queue.\n-# Updates every minute. 💎 = Server Booster (priority).`,
                )
                .addFields(fields),
        ],
    });
}

export default {
    name: "tiertests",
    async init(client, ctx) {
        await migrate();
        await refreshQueue(ctx);
        setInterval(() => refreshQueue(ctx).catch((e) => log.error("tier queue", e)), 60_000);
    },
    buttons,
    selects,
    modals,
    commands,
};
