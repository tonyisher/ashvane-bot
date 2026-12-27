// Web server (127.0.0.1 only; Caddy + Cloudflare in front):
//   <DASHBOARD_URL host>  → verification + staff dashboard
//   <TRANSCRIPTS_URL host> → ticket transcripts
import express from "express";
import crypto from "node:crypto";
import { BOT_NAME, COMMUNITY_NAME } from "../config/brand.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { dashboardRoutes, migrateDashboard } from "./dashboard.js";
import { renderTranscript } from "./render-transcript.js";
import { verifyRoutes } from "./verify.js";

// Cookie-signing secret. SESSION_SECRET is optional (warned at startup): without it a random
// per-boot secret is used, so everyone is logged out whenever the process restarts.
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
export const sessionSecret = () => process.env.SESSION_SECRET || EPHEMERAL_SECRET;
export const sign = (obj) => {
    const b = Buffer.from(JSON.stringify(obj)).toString("base64url");
    return `${b}.${crypto.createHmac("sha256", sessionSecret()).update(b).digest("base64url")}`;
};
export const unsign = (v) => {
    if (!v || !v.includes(".")) return null;
    const [b, s] = v.split(".");
    const good = crypto.createHmac("sha256", sessionSecret()).update(b).digest("base64url");
    if (s.length !== good.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(good))) return null;
    const o = JSON.parse(Buffer.from(b, "base64url").toString());
    if (o.exp && o.exp < Date.now()) return null;
    return o;
};
export const cookies = (req) =>
    Object.fromEntries(
        (req.headers.cookie || "")
            .split(";")
            .map((c) => c.trim().split("="))
            .filter((p) => p[0])
            .map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]),
    );
export const clientIp = (req) => req.get("cf-connecting-ip") || req.socket.remoteAddress;

const onHost = (h, router) => (req, res, next) =>
    (req.hostname || "").startsWith(h) ? router(req, res, next) : next();

export function page(title, body, { extraHead = "" } = {}) {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · ${esc(COMMUNITY_NAME)}</title>${extraHead}<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(ellipse at top,#1b1640,#0b0b14 60%);color:#e6e8f0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:20px}
.card{width:100%;max-width:440px;background:rgba(22,22,36,.92);border:1px solid #2c2b4a;border-radius:18px;padding:32px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.5),0 0 0 1px rgba(34,228,255,.06)}
.logo{width:76px;height:76px;border-radius:20px;box-shadow:0 0 24px rgba(34,228,255,.35)}h1{font-size:22px;margin:16px 0 6px;background:linear-gradient(90deg,#22e4ff,#b026ff);-webkit-background-clip:text;background-clip:text;color:transparent}
p{color:#a8abc4;margin:8px 0}.user{display:flex;align-items:center;justify-content:center;gap:10px;margin:18px 0;padding:10px;background:#11111c;border-radius:12px}.user img{width:36px;height:36px;border-radius:50%}
.btn{display:inline-block;width:100%;border:0;border-radius:10px;padding:13px 18px;font-size:16px;font-weight:600;color:#fff;cursor:pointer;background:linear-gradient(90deg,#1fb8d6,#8b2cff);text-decoration:none;margin-top:10px}
.btn:disabled{opacity:.5;cursor:not-allowed}.btn.discord{background:#5865f2}.g-recaptcha{display:inline-block;margin:14px 0 4px}.ok{color:#4ade80}.err{color:#f87171}small{color:#6e7191}
</style></head><body><div class="card"><img class="logo" src="/static/logo.png" alt=""><h1>${title}</h1>${body}</div></body></html>`;
}

export function startWeb(ctx) {
    const app = express();
    app.disable("x-powered-by");
    app.set("trust proxy", "loopback");
    app.use((req, res, next) => {
        res.set({
            "Cache-Control": "no-store, private",
            "X-Robots-Tag": "noindex, nofollow",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
        });
        next();
    });
    app.use("/static", express.static("assets/web", { maxAge: "7d" }));

    // ---------- transcripts ----------
    const tr = express.Router();
    tr.get("/", (req, res) =>
        res
            .type("html")
            .send(page("Transcripts", `<p>Open a transcript using the link ${esc(BOT_NAME)} sent you.</p>`)),
    );
    tr.get("/transcript/:token", async (req, res) => {
        if (!/^[\w-]{10,64}$/.test(req.params.token)) return res.status(404).send("Not found");
        const row = (await q("SELECT * FROM transcripts WHERE token=$1 AND expires_at > now()", [req.params.token]))
            .rows[0];
        if (!row)
            return res
                .status(404)
                .type("html")
                .send(
                    page(
                        "Transcript not found",
                        "<p>This transcript doesn't exist or has expired (transcripts are kept for 90 days).</p>",
                    ),
                );
        const download = "download" in req.query;
        if (download)
            res.set("Content-Disposition", `attachment; filename="${row.title.replace(/[^\w#-]+/g, "-")}.html"`);
        res.type("html").send(renderTranscript(row, { download }));
    });
    app.use(onHost("transcripts.", tr));

    // ---------- dashboard/verification host ----------
    const cap = express.Router();
    verifyRoutes(cap, ctx);
    migrateDashboard().catch((e) => log.error("dashboard migrate", e));
    dashboardRoutes(cap, ctx);
    cap.get("/", (req, res) =>
        res
            .type("html")
            .send(
                page(
                    COMMUNITY_NAME,
                    '<a class="btn" href="/verify">Verify your Discord account</a><a class="btn discord" href="/dashboard">Staff dashboard</a>',
                ),
            ),
    );
    app.use(cap); // dashboard/verification host (and anything else, e.g. local testing)

    app.use((err, req, res, next) => {
        log.error("web", err);
        res.status(500).type("html").send(page("Something went wrong", "<p>Please try again in a moment.</p>"));
    });
    const port = Number(process.env.WEB_PORT || 8820);
    app.listen(port, "127.0.0.1", () => log.info(`Web listening on 127.0.0.1:${port}`));
}
