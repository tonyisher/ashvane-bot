// Style the bot's own (managed) role: icon, gradient, shown separately.
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const roles = await rest.get(Routes.guildRoles(G));
const me = roles.find((r) => r.tags?.bot_id === process.env.DISCORD_APPLICATION_ID);
console.log("bot role", me?.name, me?.position, "hoist", me?.hoist);
const iconPath = process.env.BOT_ROLE_ICON || "assets/role-icons/first-mate.png";
const icon = "data:image/png;base64," + fs.readFileSync(iconPath).toString("base64");
try {
    await rest.patch(Routes.guildRole(G, me.id), {
        body: { hoist: true, icon, colors: { primary_color: 0xffffff, secondary_color: 0x22e4ff } },
    });
    console.log("OK: styled");
} catch (e) {
    console.log("FAILED:", e.status, e.message);
}
