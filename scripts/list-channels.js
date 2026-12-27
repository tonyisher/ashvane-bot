// Prints the server's channels grouped by category, with IDs.
import { REST, Routes } from "discord.js";
import "dotenv/config";

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const ch = await rest.get(Routes.guildChannels(process.env.GUILD_ID));
const kids = (p) => ch.filter((c) => c.parent_id === p && c.type !== 4).sort((a, b) => a.position - b.position);
const line = (c) => `  [${c.type}] ${c.name} ${c.id}${c.rate_limit_per_user ? " slow=" + c.rate_limit_per_user : ""}`;
for (const c of kids(null)) console.log(line(c));
for (const k of ch.filter((c) => c.type === 4).sort((a, b) => a.position - b.position)) {
    console.log(`CAT ${k.name} ${k.id}`);
    for (const c of kids(k.id)) console.log(line(c));
}
console.log("total", ch.length);
