// Builds staff role icons, bot avatar and bot banner from the server logo.
// Usage: node make-icons.mjs   (run from the tools folder)
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve("..", "assets");
const SRC = path.join(ROOT, "source", "server-logo.jpg");
const GRID = 16; // pixel-art grid for the head
const BBOX = { x: 204, y: 234, w: 574, h: 584 };

GlobalFonts.registerFromPath(path.join(ROOT, "fonts", "PressStart2P-Regular.ttf"), "PixelFont");

// ---------- 1. Extract the head as a GRID x GRID pixel map ----------
const { data, info } = await sharp(SRC)
    .extract({ left: BBOX.x, top: BBOX.y, width: BBOX.w, height: BBOX.h })
    .raw()
    .toBuffer({ resolveWithObject: true });
const W = info.width,
    H = info.height,
    C = info.channels;
const lum = (i) => Math.max(data[i], data[i + 1], data[i + 2]);
// dark = part of head; flood fill bright background from edges, everything unreached = head
const isDark = new Uint8Array(W * H);
for (let p = 0; p < W * H; p++) isDark[p] = lum(p * C) < 95 ? 1 : 0;
const outside = new Uint8Array(W * H);
const stack = [];
for (let x = 0; x < W; x++) {
    stack.push(x, (H - 1) * W + x);
}
for (let y = 0; y < H; y++) {
    stack.push(y * W, y * W + W - 1);
}
while (stack.length) {
    const p = stack.pop();
    if (outside[p] || isDark[p]) continue;
    outside[p] = 1;
    const x = p % W,
        y = (p / W) | 0;
    if (x > 0) stack.push(p - 1);
    if (x < W - 1) stack.push(p + 1);
    if (y > 0) stack.push(p - W);
    if (y < H - 1) stack.push(p + W);
}
// downsample to grid: cell is head if >50% inside; detail = average brightness of head pixels
const cells = [];
let maxDetail = 1;
for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
        let n = 0,
            inn = 0,
            sum = 0;
        const x0 = Math.floor((gx * W) / GRID),
            x1 = Math.floor(((gx + 1) * W) / GRID);
        const y0 = Math.floor((gy * H) / GRID),
            y1 = Math.floor(((gy + 1) * H) / GRID);
        for (let y = y0; y < y1; y++)
            for (let x = x0; x < x1; x++) {
                const p = y * W + x;
                n++;
                if (!outside[p]) {
                    inn++;
                    const L = lum(p * C);
                    if (L > 42 && L < 140) sum++;
                }
            }
        const on = inn / n > 0.5;
        // detail = share of grey (hat / stripe) pixels; glow (>140) and black (<42) are ignored
        cells.push({ on, t: on ? sum / inn : 0 });
    }
// edge cells pick up the glow's anti-aliasing, so they carry no detail
const isOn = (gx, gy) => gx >= 0 && gy >= 0 && gx < GRID && gy < GRID && cells[gy * GRID + gx].on;
cells.forEach((c, i) => {
    const gx = i % GRID,
        gy = (i / GRID) | 0;
    if (!isOn(gx - 1, gy) || !isOn(gx + 1, gy) || !isOn(gx, gy - 1) || !isOn(gx, gy + 1)) c.t = 0;
});

// ---------- helpers ----------
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

// Draw the head (pixel art) into ctx at (ox, oy) with cell size s using a diagonal gradient
function drawHead(ctx, ox, oy, s, c1, c2, { outline = true, glow = 0 } = {}) {
    const a = hex(c1),
        b = hex(c2);
    if (outline) {
        ctx.fillStyle = "rgba(10,8,25,0.95)";
        const o = Math.max(1, Math.round(s * 0.35));
        cells.forEach((c, i) => {
            if (!c.on) return;
            const gx = i % GRID,
                gy = (i / GRID) | 0;
            ctx.fillRect(ox + gx * s - o, oy + gy * s - o, s + 2 * o, s + 2 * o);
        });
    }
    if (glow) {
        ctx.shadowColor = rgb(mix(a, b, 0.5));
        ctx.shadowBlur = glow;
    }
    cells.forEach((c, i) => {
        if (!c.on) return;
        const gx = i % GRID,
            gy = (i / GRID) | 0;
        const pos = (gx + gy) / (2 * (GRID - 1)); // diagonal gradient
        let col = mix(a, b, pos);
        // dark original pixels -> base colour; lighter original details -> shaded lighter
        col = c.t > 0.45 ? mix(col, [255, 255, 255], 0.6) : mix(col, [0, 0, 0], 0.12);
        ctx.fillStyle = rgb(col);
        ctx.fillRect(ox + gx * s, oy + gy * s, s, s);
    });
    ctx.shadowBlur = 0;
}

// ---------- 2. Staff role icons ----------
export const STAFF = [
    ["asterisk", "*", "#FFFFFF", "#B8C6FF"],
    ["first-mate", "First Mate", "#FFFFFF", "#22E4FF"],
    ["owner", "Owner of Capitano", "#22E4FF", "#B026FF"],
    ["co-owner", "Co-Owner", "#FF8A00", "#FFE7A3"],
    ["manager", "Manager", "#FF3CAC", "#FF9A5A"],
    ["developer", "Developer", "#1FD86B", "#C4FFD8"],
    ["admin", "Admin", "#E8344E", "#FF8FA3"],
    ["moderator", "Moderator", "#2563FF", "#4FD8FF"],
    ["helper", "Helper", "#5CC8FF", "#D8F6FF"],
    ["tier-tester", "Tier Tester", "#FF2D95", "#FFB3DA"],
    ["member", "Member", "#94A3B8", "#E2E8F0"],
];
const iconDir = path.join(ROOT, "role-icons");
for (const [file, , c1, c2] of STAFF) {
    const size = 256,
        s = 14,
        off = (size - GRID * s) / 2;
    const cv = createCanvas(size, size);
    const ctx = cv.getContext("2d");
    drawHead(ctx, off, off, s, c1, c2);
    fs.writeFileSync(path.join(iconDir, `${file}.png`), await cv.encode("png"));
}

// Sourced icons (Twemoji, CC-BY 4.0) rendered to PNG
const tw = [
    ["1f48e", "server-booster"],
    ["1f3a5", "content-creator"],
    ["2694", "1v1"],
    ["1f3c6", "tier-results"],
    ["1f4cb", "verified"],
];
for (const [code, name] of tw) {
    await sharp(path.join(ROOT, "source", "twemoji", `${code}.svg`), { density: 600 })
        .resize(256, 256)
        .png()
        .toFile(path.join(iconDir, `${name}.png`));
}

// Preview sheet of all staff icons with names and colours (dark + light rows)
{
    const cols = STAFF.length,
        cw = 150;
    const cv = createCanvas(cols * cw, 420);
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#313338";
    ctx.fillRect(0, 0, cv.width, 210);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 210, cv.width, 210);
    for (let i = 0; i < cols; i++) {
        const [file, label, c1, c2] = STAFF[i];
        const img = await loadImage(path.join(iconDir, `${file}.png`));
        for (const [y0, fg] of [
            [0, "#F2F3F5"],
            [210, "#060607"],
        ]) {
            ctx.drawImage(img, i * cw + 27, y0 + 14, 96, 96);
            ctx.drawImage(img, i * cw + 20, y0 + 122, 20, 20); // actual size beside a name
            ctx.font = "bold 15px Arial";
            const g = ctx.createLinearGradient(i * cw + 44, 0, i * cw + 140, 0);
            g.addColorStop(0, c1);
            g.addColorStop(1, c2);
            ctx.fillStyle = g;
            ctx.fillText(label, i * cw + 44, y0 + 138);
            ctx.fillStyle = fg;
            ctx.font = "11px Arial";
            ctx.fillText(`${c1} → ${c2}`, i * cw + 14, y0 + 170);
        }
    }
    fs.writeFileSync(path.join(iconDir, "_preview.png"), await cv.encode("png"));
}

// ---------- 3. Bot avatar (1024) ----------
function background(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#0B0A2A");
    g.addColorStop(0.55, "#1A0F4A");
    g.addColorStop(1, "#062A4A");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // neon circuit traces
    ctx.lineWidth = Math.max(2, w / 260);
    ctx.lineCap = "square";
    const rnd = mulberry(7);
    for (let k = 0; k < 26; k++) {
        const cyan = rnd() > 0.5;
        ctx.strokeStyle = cyan ? "rgba(34,228,255,0.35)" : "rgba(170,80,255,0.35)";
        ctx.shadowColor = cyan ? "#22E4FF" : "#AA50FF";
        ctx.shadowBlur = w / 60;
        let x = rnd() * w,
            y = rnd() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let s = 0; s < 4; s++) {
            if (s % 2) y += (rnd() - 0.5) * h * 0.5;
            else x += (rnd() - 0.5) * w * 0.5;
            ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(x - w / 160, y - w / 160, w / 80, w / 80);
    }
    ctx.shadowBlur = 0;
}
function mulberry(a) {
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const botDir = path.join(ROOT, "bot");
{
    const size = 1024;
    const cv = createCanvas(size, size);
    const ctx = cv.getContext("2d");
    background(ctx, size, size);
    const s = 40,
        off = (size - GRID * s) / 2;
    drawHead(ctx, off, off - 10, s, "#22E4FF", "#9B5CFF", { glow: 60 });
    fs.writeFileSync(path.join(botDir, "first-mate-avatar.png"), await cv.encode("png"));
}

// ---------- 4. Bot banner (1360x480 = 2x Discord's 680x240) ----------
{
    const w = 1360,
        h = 480;
    const cv = createCanvas(w, h);
    const ctx = cv.getContext("2d");
    background(ctx, w, h);
    const shade = ctx.createLinearGradient(420, 0, w, 0);
    shade.addColorStop(0, "rgba(8,6,30,0)");
    shade.addColorStop(0.12, "rgba(8,6,30,0.78)");
    shade.addColorStop(1, "rgba(8,6,30,0.6)");
    ctx.fillStyle = shade;
    ctx.fillRect(420, 120, w - 420, 260);
    const s = 20;
    drawHead(ctx, 90, (h - GRID * s) / 2, s, "#22E4FF", "#9B5CFF", { glow: 40 });
    ctx.font = "64px PixelFont";
    const g = ctx.createLinearGradient(520, 0, 1250, 0);
    g.addColorStop(0, "#22E4FF");
    g.addColorStop(1, "#C08CFF");
    ctx.shadowColor = "#22E4FF";
    ctx.shadowBlur = 24;
    ctx.fillStyle = g;
    ctx.fillText("FIRST MATE", 500, 230);
    ctx.shadowBlur = 0;
    ctx.font = "22px PixelFont";
    ctx.fillStyle = "#E6E1FF";
    ctx.fillText("CAPITANO'S NETWORK", 504, 290);
    ctx.font = "16px PixelFont";
    ctx.fillStyle = "rgba(200,190,255,0.75)";
    ctx.fillText("TIER TESTS  ·  STATS  ·  SECURITY", 504, 340);
    fs.writeFileSync(path.join(botDir, "first-mate-banner.png"), await cv.encode("png"));
}
console.log("done");
