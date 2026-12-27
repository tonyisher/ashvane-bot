import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
const dir = process.argv[2];
const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".png"))
    .sort();
const cols = 6,
    cell = 150;
const comps = [];
for (const [i, f] of files.entries()) {
    const x = (i % cols) * cell,
        y = Math.floor(i / cols) * cell;
    comps.push({
        input: await sharp(path.join(dir, f)).resize(96, 96, { fit: "contain", background: "#0000" }).png().toBuffer(),
        left: x + 27,
        top: y + 10,
    });
    const label = Buffer.from(
        `<svg width="${cell}" height="30"><text x="${cell / 2}" y="18" font-size="11" fill="#ddd" text-anchor="middle" font-family="Arial">${f.replace(/^\d+-/, "").replace(".png", "").slice(0, 22)}</text></svg>`,
    );
    comps.push({ input: label, left: x, top: y + 112 });
}
await sharp({
    create: { width: cols * cell, height: Math.ceil(files.length / cols) * cell, channels: 4, background: "#313338" },
})
    .composite(comps)
    .png()
    .toFile(process.argv[3]);
