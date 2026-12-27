// Puts icons on Capitano's existing roles, matched by name. Touches nothing but the icon.
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const RULES = [
    [/^S tier \(/i, "mc/Netherite_Sword.png"],
    [/^B tier \(/i, "mc/Iron_Sword.png"],
    [/^C tier \(/i, "mc/Stone_Sword.png"],
    [/^D tier \(/i, "mc/Wooden_Sword.png"], // not "D tier demon"
    [/^SW Tier Tester$/i, "mc/Bow.png"],
    [/^MIDF Tier Tester$/i, "mc/Diamond_Chestplate.png"],
    [/^BEDF Tier Tester$/i, "mc/Red_Bed.png"],
    [/^BUHC Tier Tester$/i, "mc/Golden_Apple.png"],
    [/^NODE Tier Tester$/i, "mc/Splash_Potion_of_Healing.png"],
    [/^SG Tier Tester$/i, "mc/Chest.png"],
    [/^Senior Tier Tester$/i, "mc/Totem_of_Undying.png"],
    [/^Owner$/, "owner.png"],
    [/^Co-Owner$/, "co-owner.png"],
    [/^Thumbnail Maker$/i, "thumbnail-maker.png"],
];
const roles = await rest.get(Routes.guildRoles(G));
for (const [re, file] of RULES) {
    const hits = roles.filter((r) => re.test(r.name) && !r.managed);
    if (!hits.length) {
        console.log("NO ROLE for", re);
        continue;
    }
    const icon = "data:image/png;base64," + fs.readFileSync(`assets/role-icons/${file}`).toString("base64");
    for (const r of hits) {
        try {
            await rest.patch(Routes.guildRole(G, r.id), {
                body: { icon, unicode_emoji: null },
                reason: "Role icons requested by Capitano",
            });
            console.log("✓", r.name, "←", file);
        } catch (e) {
            console.log("✗", r.name, e.status, e.message);
        }
    }
}
