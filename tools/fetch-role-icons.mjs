// Role icons from emoji.gg (matching flat "Icon" set). Re-run to re-download.
import path from "node:path";
import sharp from "sharp";
const OUT = path.resolve("..", "assets", "role-icons");
const ICONS = {
    owner: "921819-goldcrownicon",
    "co-owner": "436079-silvercrownicon",
    manager: "810602-manager",
    developer: "439506-blurplecodebracketsicon",
    admin: "67711-crimsonshieldicon",
    moderator: "30037-blurplehammer",
    helper: "12888-goldlifebuoyicon",
    "tier-tester": "531446-diamondsword",
    member: "515746-silververifiedbadgeicon",
    "first-mate": "571728-blurplesettingsgearicon",
    asterisk: "73545-crimsonredgiantstar",
    partner: "418266-goldlinkchainicon",
    "partnership-manager": "347737-silverlinkchainicon",
    "server-booster": "286064-blurplegemicon",
    "content-creator": "832934-youtube", // standard red YouTube logo (Capitano's request),
    vip: "6913-hotpinkverifiedbadgeicon",
    veteran: "162649-starmedal",
};
for (const [name, slug] of Object.entries(ICONS)) {
    const r = await fetch(`https://cdn3.emoji.gg/emojis/${slug}.png`, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) throw new Error(`${slug}: ${r.status}`);
    const nearest = slug.includes("diamondsword") ? "nearest" : "lanczos3"; // keep pixel art crisp
    await sharp(Buffer.from(await r.arrayBuffer()))
        .resize(256, 256, { fit: "contain", background: "#0000", kernel: nearest })
        .png()
        .toFile(path.join(OUT, `${name}.png`));
    console.log(name, "←", slug);
}
