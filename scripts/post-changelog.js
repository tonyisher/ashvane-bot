// One-off: posts the 16 Dec 2026 changelog (members → #changelogs, staff → #staff-changelogs).
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const C = JSON.parse(fs.readFileSync("data/channels.json", "utf8"));
const ch = (k) => (C[k] ? `<#${C[k]}>` : `#${k}`);
const APPLY = process.argv.includes("--apply");
const footer = { text: `${process.env.BOT_NAME || "Ashvane"} • ${process.env.COMMUNITY_NAME || "Capitano's Network"}` };
const ts = new Date().toISOString();

const member = {
    title: `📝 ${process.env.BOT_NAME || "Ashvane"} update: 16 December 2026`,
    color: 0x22e4ff,
    description: [
        "A big update with a lot of new features. Here's everything that's new:",
        "",
        "**🆙 Levels**",
        `Chat to earn XP and level up, all the way to **level 15**. Level 5, 10 and 15 give you a role, and level 15 unlocks ${ch("selfpromo")}.`,
        "• `/rank` shows your level card · `/leaderboard` shows the top 10",
        "• Wearing the server tag earns **1.5× XP**",
        "",
        "**👋 Welcome cards**",
        `New members get a welcome card in ${ch("welcome")} with their avatar and Discord banner.`,
        "",
        "**🏆 Tier test results**",
        `After your test, the tester gives your result right in the ticket. You get a result image (winner vs loser skins, score and skill ratings) posted in ${ch("results")} and sent to your DMs, and your tier role is given automatically.`,
        "• `/tiers` shows anyone's tiers in every mode",
        "",
        "**🎁 Giveaways**",
        `Giveaways in ${ch("giveaways")} now run on ${process.env.BOT_NAME || "Ashvane"}. Press **Enter** to join. Server Boosters get **2 entries** 💎`,
        "",
        "**📝 Applications**",
        `Apply for **Staff** or **Content Creator** (Famous role) in ${ch("applications")}. You'll get a DM when staff decide.`,
        "",
        "**🎵 Music**",
        "Join a voice channel and use `/play` with a song name or YouTube link.",
        "• `/skip` `/pause` `/stop` `/queue` `/loop` `/shuffle` `/volume` `/nowplaying` `/unqueue`",
        "• The now-playing message has buttons too",
        "",
        "**😀 New emojis**",
        "47 new Minecraft PvP emojis, like :netherite_sword: :golden_apple: :ender_pearl: :tnt: and more.",
        "",
        "**🔢 Counting**",
        `${process.env.BOT_NAME || "Ashvane"} now runs ${ch("counting")} on its own. The count carries on from where it was.`,
        "",
        `-# Found a bug or have an idea? Open a ticket in ${ch("tickets")}.`,
    ].join("\n"),
    footer,
    timestamp: ts,
};

const staff = {
    title: "🛡️ Staff update: 16 December 2026",
    color: 0xb026ff,
    description: [
        `**🖥️ Staff dashboard:** ${process.env.DASHBOARD_URL || "https://capitano.minorsnetwork.net"}/dashboard`,
        "Log in with Discord (staff only).",
        "• **Overview:** bot, server and service status, open tickets, applications, DMs and more",
        "• **Staff:** the whole team by role",
        "• **Notes:** shared team notes (pin the important ones) and private notes on members",
        "• **Role guidebook:** what every role is for. New staff, start here!",
        `• **Admin+ only:** add/remove staff roles, post as ${process.env.BOT_NAME || "Ashvane"}, read and reply to the bot's DMs`,
        "-# Every dashboard action is logged with your name. You can only manage roles below your own.",
        "",
        "**🏆 Tier testers**",
        "Tier test tickets now have a **Give Result** button: pick the tier, fill in both IGNs, the score (player first, e.g. `3-2`) and five ratings from 1 to 10 (Aim, Movement, Combos, Strategy, Consistency). The bot makes the image, gives the role, posts the result and DMs the player.",
        "",
        "**📝 Applications (Admin+)**",
        "New applications show up in staff chat with **Accept** / **Deny**. Denying needs a reason, which is sent to the applicant. `/applications` lists pending ones.",
        "",
        "**🎁 Giveaways (Moderator+)**",
        "`/giveaway start` (prize, duration like `1d 12h`, winners, optional level or role requirement) · `/giveaway end` · `/giveaway reroll` · `/giveaway list`",
        "",
        "**🆙 Levels (Admin+)**",
        "`/setlevel` sets someone's level.",
        "",
        "**🎵 Music**",
        "Staff can skip, stop or remove anyone's songs. Members can only do that for their own songs (unless only 1-2 people are listening).",
    ].join("\n"),
    footer,
    timestamp: ts,
};

const emojis = await rest.get(Routes.guildEmojis(process.env.GUILD_ID));
const fill = (t) =>
    t.replace(/:([a-z0-9_]+):/g, (m, n) => {
        const e = emojis.find((x) => x.name === n);
        return e ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : m;
    });
member.description = fill(member.description);
for (const [key, embed] of [
    ["changelog", member],
    ["staffchangelog", staff],
]) {
    if (!C[key]) {
        console.log("no channel", key);
        continue;
    }
    console.log(key, C[key], embed.description.length, "chars");
    if (APPLY) {
        const m = await rest.post(Routes.channelMessages(C[key]), {
            body: { embeds: [embed], allowed_mentions: { parse: [] } },
        });
        console.log("posted", m.id);
    }
}
