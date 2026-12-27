// node scripts/peek.js <channelKey> [count] — shows a channel's name and its latest messages (titles only).
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const ids = JSON.parse(fs.readFileSync("data/channels.json", "utf8"));
const id = ids[process.argv[2]] || process.argv[2];
const ch = await rest.get(Routes.channel(id));
const msgs = await rest.get(Routes.channelMessages(id), {
    query: new URLSearchParams({ limit: process.argv[3] || "3" }),
});
console.log("#" + ch.name);
for (const m of msgs) console.log("-", m.author.username, "|", m.embeds[0]?.title || m.content.slice(0, 80));
