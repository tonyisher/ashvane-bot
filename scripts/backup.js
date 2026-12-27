// Full snapshot of roles, channels (with permissions), members' roles, bans and settings → data/backups/<time>.json
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const members = [];
for (let after = "0"; ; ) {
    const batch = await rest.get(Routes.guildMembers(G), { query: new URLSearchParams({ limit: "1000", after }) });
    members.push(...batch);
    if (batch.length < 1000) break;
    after = batch.at(-1).user.id;
}
const snap = {
    takenAt: new Date().toISOString(),
    guild: await rest.get(Routes.guild(G)),
    roles: await rest.get(Routes.guildRoles(G)),
    channels: await rest.get(Routes.guildChannels(G)),
    members: members.map((m) => ({
        id: m.user.id,
        username: m.user.username,
        nick: m.nick,
        roles: m.roles,
        bot: !!m.user.bot,
    })),
    bans: await rest.get(Routes.guildBans(G), { query: new URLSearchParams({ limit: "1000" }) }),
};
const file = `data/backups/${snap.takenAt.replace(/[:.]/g, "-")}.json`;
fs.writeFileSync(file, JSON.stringify(snap, null, 1));
console.log(
    `Saved ${file}: ${snap.roles.length} roles, ${snap.channels.length} channels, ${snap.members.length} members, ${snap.bans.length} bans`,
);
