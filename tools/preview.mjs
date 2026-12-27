import sharp from "sharp";
const names = [
    "asterisk",
    "first-mate",
    "owner",
    "co-owner",
    "manager",
    "developer",
    "admin",
    "moderator",
    "helper",
    "tier-tester",
    "member",
];
const bufs = await Promise.all(
    names.map(async (n, i) => ({
        input: await sharp(`../assets/role-icons/${n}.png`).resize(64, 64).toBuffer(),
        left: 16 + i * 80,
        top: 16,
    })),
);
await sharp({ create: { width: 16 + names.length * 80, height: 96, channels: 4, background: "#313338" } })
    .composite(bufs)
    .png()
    .toFile("../assets/role-icons/_preview.png");
