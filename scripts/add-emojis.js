// Adds Minecraft PvP item emojis to the server. Skips any name that already exists; never removes or renames emojis.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const APPLY = process.argv.includes("--apply");
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const items = {
    ...JSON.parse(fs.readFileSync("assets/source/minecraft/items.json", "utf8")),
    ...JSON.parse(fs.readFileSync("assets/source/minecraft/items2.json", "utf8")),
};
const SKIP = new Set(["Painting", "Item_Frame", "Fishing_Rod", "Golden_Helmet", "Iron_Chestplate"]);
const existing = new Set((await rest.get(Routes.guildEmojis(G))).map((e) => e.name.toLowerCase()));
let added = 0;
for (const [item, b64] of Object.entries(items)) {
    if (SKIP.has(item)) continue;
    const name = item
        .toLowerCase()
        .replace(/^splash_potion_of_/, "potion_")
        .replace(/^potion_of_/, "potion_")
        .replace(/_of_the_/g, "_")
        .slice(0, 32);
    if (existing.has(name)) {
        console.log("exists", name);
        continue;
    }
    const img = await loadImage(Buffer.from(b64, "base64"));
    const cv = createCanvas(128, 128);
    const cx = cv.getContext("2d");
    cx.imageSmoothingEnabled = false; // keep pixels sharp
    cx.drawImage(img, 0, 0, 128, 128);
    const png = cv.toBuffer("image/png");
    console.log(APPLY ? "ADD" : "would add", `:${name}:`);
    if (APPLY) {
        try {
            await rest.post(Routes.guildEmojis(G), {
                body: { name, image: "data:image/png;base64," + png.toString("base64") },
                reason: "More emojis (requested by Capitano)",
            });
            added++;
        } catch (e) {
            console.log("  failed", e.status, e.message);
        }
    }
}
console.log(APPLY ? `Added ${added} emojis.` : "Dry run.");
