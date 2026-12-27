// Minecraft item sprites (from the Minecraft Wiki) → 256px role icons, kept pixel-sharp.
import fs from "node:fs";
import sharp from "sharp";
const items = JSON.parse(fs.readFileSync("../assets/source/minecraft/items.json", "utf8"));
fs.mkdirSync("../assets/role-icons/mc", { recursive: true });
for (const [n, b64] of Object.entries(items)) {
    await sharp(Buffer.from(b64, "base64"))
        .resize(256, 256, { kernel: "nearest", fit: "contain", background: "#0000" })
        .png()
        .toFile(`../assets/role-icons/mc/${n}.png`);
}
console.log(Object.keys(items).length, "items");
