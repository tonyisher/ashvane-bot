// One-off: "S Tier (Mode)" -> "Mid S Tier (Mode)" for held roles; delete tier roles nobody holds.
import { REST, Routes } from "discord.js";
import "dotenv/config";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const roles = await rest.get(Routes.guildRoles(G));
const members = await rest.get(Routes.guildMembers(G), { query: new URLSearchParams({ limit: "1000" }) });
let renamed = 0,
    deleted = 0;
for (const r of roles) {
    const m = r.name.match(/^([SABCD]) Tier \((.+)\)$/);
    if (!m) continue;
    const n = members.filter((x) => x.roles.includes(r.id)).length;
    if (n) {
        await rest.patch(Routes.guildRole(G, r.id), { body: { name: `Mid ${m[1]} Tier (${m[2]})` } });
        renamed++;
    } else {
        await rest.delete(Routes.guildRole(G, r.id), { reason: "Tier roles are now created when first awarded" });
        deleted++;
    }
}
console.log({ renamed, deleted });
