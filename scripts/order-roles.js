// Re-orders roles to match src/config/roles.js. Run after setup-roles.js.
//   node scripts/order-roles.js [--apply]
// Capitano now manages the layout himself: these scripts would overwrite his changes.
if (!process.argv.includes("--overwrite-capitanos-changes")) {
    console.log("Blocked: this script would undo Capitano's own changes to the server.");
    process.exit(1);
}
import { REST, Routes } from "discord.js";
import "dotenv/config";
import { ROLES } from "../src/config/roles.js";

const APPLY = process.argv.includes("--apply");
const G = process.env.GUILD_ID;
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const roles = await rest.get(Routes.guildRoles(G));
const me = await rest.get(Routes.user("@me"));
const botRole = roles.find((r) => r.tags?.bot_id === me.id);

const find = (cfg) =>
    cfg.managedBooster
        ? roles.find((r) => r.tags && "premium_subscriber" in r.tags)
        : (cfg.from || []).map((id) => roles.find((r) => r.id === id)).find(Boolean) ||
          roles.find((r) => r.name === cfg.name && !r.managed);

const wanted = ROLES.filter((c) => !c.aboveBot)
    .map(find)
    .filter(Boolean);
const wantedIds = new Set(wanted.map((r) => r.id));
// roles not in config (other bots' managed roles etc.) go to the bottom, keeping their relative order
const others = roles
    .filter(
        (r) =>
            r.id !== G &&
            r.id !== botRole.id &&
            !wantedIds.has(r.id) &&
            !ROLES.some((c) => c.aboveBot && c.name === r.name),
    )
    .sort((a, b) => b.position - a.position);
const topDown = [...wanted, ...others];
console.log("Bot role position:", botRole.position, "| ordering", topDown.length, "roles");
console.log("Unlisted roles placed at bottom:", others.map((r) => r.name).join(", ") || "none");
const body = topDown
    .slice()
    .reverse()
    .map((r, i) => ({ id: r.id, position: i + 1 }));
body.push({ id: botRole.id, position: body.length + 1 });
if (APPLY) {
    try {
        await rest.patch(Routes.guildRoles(G), { body });
        console.log("Order applied.");
    } catch (e) {
        console.log("FAILED:", e.status, e.code, e.message, JSON.stringify(e.rawError?.errors || {}).slice(0, 600));
    }
} else
    console.log(
        "Dry run. Top 15:",
        topDown
            .slice(0, 15)
            .map((r) => r.name)
            .join(" > "),
    );
