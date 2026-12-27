// Shared image-card helpers (rank cards, welcome cards, tier results).
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import path from "node:path";
import { BOT_USER_AGENT } from "../config/brand.js";

const F = path.resolve("assets", "fonts");
GlobalFonts.registerFromPath(path.join(F, "Lato-Regular.ttf"), "Lato");
GlobalFonts.registerFromPath(path.join(F, "Lato-Bold.ttf"), "Lato Bold");
GlobalFonts.registerFromPath(path.join(F, "Lato-Black.ttf"), "Lato Black");
GlobalFonts.registerFromPath(path.join(F, "PressStart2P-Regular.ttf"), "Pixel");

export { createCanvas };
export const BRAND = {
    cyan: "#22E4FF",
    purple: "#B026FF",
    bg: "#0E0D1A",
    panel: "#181629",
    text: "#F2F3F5",
    muted: "#A8ABC4",
};

export async function img(src) {
    try {
        if (typeof src === "string" && /^https?:/.test(src)) {
            const r = await fetch(src, {
                signal: AbortSignal.timeout(8000),
                headers: { "User-Agent": BOT_USER_AGENT },
            });
            if (!r.ok) return null;
            return await loadImage(Buffer.from(await r.arrayBuffer()));
        }
        return await loadImage(src);
    } catch {
        return null;
    }
}

export function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/** Draws an image covering the box (like CSS object-fit: cover). */
export function cover(ctx, image, x, y, w, h) {
    const s = Math.max(w / image.width, h / image.height);
    const iw = image.width * s,
        ih = image.height * s;
    ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

export function circleImage(ctx, image, cx, cy, r, ring = null) {
    if (ring) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
        const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        g.addColorStop(0, ring[0]);
        g.addColorStop(1, ring[1]);
        ctx.fillStyle = g;
        ctx.fill();
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (image) ctx.drawImage(image, cx - r, cy - r, r * 2, r * 2);
    else {
        ctx.fillStyle = "#2b2d31";
        ctx.fill();
    }
    ctx.restore();
}

/** Shrinks the font until the text fits. */
export function fitText(ctx, text, maxW, size, family) {
    let s = size;
    do {
        ctx.font = `${s}px "${family}"`;
        s -= 2;
    } while (ctx.measureText(text).width > maxW && s > 10);
    return text;
}

export const brandGradient = (ctx, x0, y0, x1, y1) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, BRAND.cyan);
    g.addColorStop(1, BRAND.purple);
    return g;
};
