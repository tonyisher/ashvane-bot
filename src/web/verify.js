// Verification: Discord login → reCAPTCHA → VPN/proxy check → alt check (IP, device cookie, browser fingerprint).
import express from "express";
import crypto from "node:crypto";
import { COMMUNITY_NAME, INVITE_URL } from "../config/brand.js";
import { DASHBOARD_URL } from "../config/env.js";
import { q } from "../lib/db.js";
import { log } from "../lib/logger.js";
import { onVerified, onVerifyFailed } from "../modules/verification.js";
import { finishDashboardLogin } from "./dashboard.js";
import { clientIp, cookies, page, sessionSecret, sign, unsign } from "./server.js";

const BASE = () => DASHBOARD_URL;
const REDIRECT = () => `${BASE()}/verify/callback`;
const hmac = (v) => crypto.createHmac("sha256", sessionSecret()).update(String(v)).digest("hex");
// reCAPTCHA is optional (warned at startup): active only when both keys are set
const CAPTCHA = () => !!(process.env.RECAPTCHA_SITE_KEY && process.env.RECAPTCHA_SECRET_KEY);
const setCookie = (res, name, val, maxAgeS) =>
    res.append(
        "Set-Cookie",
        `${name}=${encodeURIComponent(val)}; Path=/; Max-Age=${maxAgeS}; HttpOnly; SameSite=Lax${BASE().startsWith("https") ? "; Secure" : ""}`,
    );
const esc = (s = "") =>
    String(s).replace(
        /[&<>"]/g,
        (c) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
            })[c],
    );

// simple per-IP rate limit
const hits = new Map();
const limited = (ip, max = 12, windowMs = 10 * 60_000) => {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(ip, arr);
    return arr.length > max;
};

async function proxyCheck(ip) {
    const key = process.env.PROXYCHECK_API_KEY;
    if (!key) return { bad: false, ok: false, country: null }; // not configured: check skipped (warned at startup)
    try {
        const r = await fetch(`https://proxycheck.io/v2/${encodeURIComponent(ip)}?key=${key}&vpn=3&risk=1&asn=1`, {
            signal: AbortSignal.timeout(6000),
        });
        const j = await r.json();
        const d = j[ip] || {};
        return {
            bad: d.proxy === "yes" || d.vpn === "yes" || Number(d.risk || 0) >= 67,
            type: d.type,
            risk: Number(d.risk || 0),
            country: d.isocode,
            provider: d.provider,
            ok: j.status === "ok" || j.status === "warning",
        };
    } catch (e) {
        log.warn("proxycheck failed", e.message);
        return { bad: false, ok: false };
    }
}

async function captchaOk(token, ip) {
    if (!CAPTCHA()) return true; // not configured: check skipped (warned at startup)
    if (!token) return false;
    const r = await fetch("https://www.google.com/recaptcha/api/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ secret: process.env.RECAPTCHA_SECRET_KEY, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    return !!j.success;
}

const FP_SCRIPT = `
async function fp(){const c=document.createElement('canvas');c.width=240;c.height=60;const x=c.getContext('2d');x.textBaseline='top';x.font='16px Arial';x.fillStyle='#f60';x.fillRect(100,1,62,20);x.fillStyle='#069';x.fillText('Ashvane ✦ 1v1 😀',2,15);x.fillStyle='rgba(102,204,0,.7)';x.fillText('Ashvane ✦ 1v1 😀',4,17);
let gl='';try{const g=document.createElement('canvas').getContext('webgl');const e=g.getExtension('WEBGL_debug_renderer_info');gl=g.getParameter(e.UNMASKED_VENDOR_WEBGL)+'|'+g.getParameter(e.UNMASKED_RENDERER_WEBGL)}catch(_){}
const parts=[navigator.userAgent,navigator.language,(navigator.languages||[]).join(','),navigator.platform,navigator.hardwareConcurrency,navigator.deviceMemory,screen.width+'x'+screen.height+'x'+screen.colorDepth,devicePixelRatio,Intl.DateTimeFormat().resolvedOptions().timeZone,new Date().getTimezoneOffset(),gl,c.toDataURL()];
const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(parts.join('||')));return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')}
let token=null;function onCaptcha(t){token=t;document.getElementById('go').disabled=false}function onExpired(){token=null;document.getElementById('go').disabled=true}
async function go(){const b=document.getElementById('go');b.disabled=true;b.textContent='Checking…';const m=document.getElementById('msg');
try{const r=await fetch('/verify/submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({captcha:token,fp:await fp()})});const j=await r.json();
if(j.ok){document.getElementById('box').innerHTML='<p class="ok" style="font-size:18px">✅ You\\'re verified!</p><p>You now have full access to the server.</p><a class="btn discord" href="'+j.back+'">Back to Discord</a>';}
else{m.className='err';m.textContent=j.error||'Verification failed.';if(window.grecaptcha)grecaptcha.reset();b.textContent='Verify';}}catch(e){m.className='err';m.textContent='Verification failed. Please try again.';b.disabled=false;b.textContent='Verify'}}`;

export function verifyRoutes(r, ctx) {
    r.get("/verify", async (req, res) => {
        const s = unsign(cookies(req).fm_v);
        if (!s)
            return res.type("html").send(
                page(
                    "Get your verification link",
                    `<p>Verification links are personal. Go to <b>#verify</b> in ${esc(COMMUNITY_NAME)}, press <b>Verify</b>, and open the private link the bot gives you.</p>
      <a class="btn discord" href="https://discord.com/channels/${ctx.guild.id}/${ctx.channels.verify || ""}">Open #verify in Discord</a>`,
                ),
            );
        const member = await ctx.guild.members.fetch(s.uid).catch(() => null);
        if (!member)
            return res
                .type("html")
                .send(
                    page(
                        "Join the server first",
                        `<p>You need to be in ${esc(COMMUNITY_NAME)} to verify.</p><a class="btn discord" href="${esc(INVITE_URL)}">Join the server</a>`,
                    ),
                );
        if (!ctx.has(member, "unverified") && (ctx.has(member, "member") || ctx.isOwnerUser(member.id)))
            return res
                .type("html")
                .send(
                    page(
                        "Already verified",
                        '<p class="ok">✅ You\'re already verified. Enjoy the server!</p><a class="btn discord" href="https://discord.com/channels/' +
                            ctx.guild.id +
                            '">Open Discord</a>',
                    ),
                );
        if (!cookies(req).fm_d) setCookie(res, "fm_d", crypto.randomBytes(16).toString("hex"), 60 * 60 * 24 * 400);
        const box = CAPTCHA()
            ? `
      <div class="g-recaptcha" data-sitekey="${esc(process.env.RECAPTCHA_SITE_KEY)}" data-callback="onCaptcha" data-expired-callback="onExpired" data-theme="dark"></div>
      <button class="btn" id="go" disabled onclick="go()">Verify</button><p id="msg"></p>`
            : `
      <button class="btn" id="go" onclick="go()">Verify</button><p id="msg"></p>`;
        res.type("html").send(
            page(
                "Verify your account",
                `
      <div class="user"><img src="${esc(s.avatar)}" alt=""><b>${esc(s.name)}</b></div>
      <div id="box"><p>${CAPTCHA() ? "Tick the box below to prove you're human. Turn off any VPN or proxy first." : "Press the button below to prove you're human. Turn off any VPN or proxy first."}</p>
      ${box}
      <small>We check your connection to stop alt accounts. Your IP address is never stored, only a one-way code made from it.</small></div>
      <script>${FP_SCRIPT}</script>`,
                {
                    extraHead: CAPTCHA()
                        ? '<script src="https://www.google.com/recaptcha/api.js" async defer></script>'
                        : "",
                },
            ),
        );
    });

    r.get("/verify/callback", async (req, res) => {
        if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET)
            return res
                .status(503)
                .type("html")
                .send(page("Login unavailable", "<p>Discord login is not configured on this server.</p>")); // OAuth off (warned at startup)
        const st = unsign(cookies(req).fm_state);
        if (req.query.error === "interaction_required" || req.query.error === "consent_required") {
            // prompt=none failed (first visit): ask normally
            const state = crypto.randomBytes(16).toString("hex");
            setCookie(res, "fm_state", sign({ state, next: st?.next, exp: Date.now() + 10 * 60_000 }), 600);
            const u = new URL("https://discord.com/oauth2/authorize");
            u.search = new URLSearchParams({
                client_id: process.env.DISCORD_CLIENT_ID,
                response_type: "code",
                redirect_uri: REDIRECT(),
                scope: "identify",
                state,
            });
            return res.redirect(u.toString());
        }
        if (!st || st.state !== req.query.state || !req.query.code)
            return res
                .status(400)
                .type("html")
                .send(
                    page(
                        "Login expired",
                        `<p>Please start again.</p><a class="btn" href="${st?.next === "dash" ? "/dashboard" : "/verify"}">Try again</a>`,
                    ),
                );
        const tok = await fetch("https://discord.com/api/oauth2/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: process.env.DISCORD_CLIENT_ID,
                client_secret: process.env.DISCORD_CLIENT_SECRET,
                grant_type: "authorization_code",
                code: String(req.query.code),
                redirect_uri: REDIRECT(),
            }),
        }).then((x) => x.json());
        if (!tok.access_token)
            return res
                .status(400)
                .type("html")
                .send(
                    page(
                        "Login failed",
                        '<p>Discord login failed. Please try again.</p><a class="btn" href="/verify">Try again</a>',
                    ),
                );
        const u = await fetch("https://discord.com/api/users/@me", {
            headers: { Authorization: `Bearer ${tok.access_token}` },
        }).then((x) => x.json());
        if (!u.id)
            return res
                .status(400)
                .type("html")
                .send(page("Login failed", "<p>Discord login failed. Please try again.</p>"));
        if (st.next === "dash") return finishDashboardLogin(res, u);
        if (st.next !== "dash") {
            setCookie(res, "fm_state", "", 0);
            return res.redirect("/verify");
        }
        const avatar = u.avatar
            ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`
            : `https://cdn.discordapp.com/embed/avatars/${(BigInt(u.id) >> 22n) % 6n}.png`;
        setCookie(
            res,
            "fm_v",
            sign({
                uid: u.id,
                name: u.global_name || u.username,
                avatar,
                exp: Date.now() + 20 * 60_000,
            }),
            1200,
        );
        setCookie(res, "fm_state", "", 0);
        res.redirect("/verify");
    });

    // Personal one-time link from the Verify button in Discord
    r.get("/verify/:token", async (req, res, next) => {
        const token = req.params.token;
        if (!/^[\w-]{30,40}$/.test(token)) return next();
        if (limited(clientIp(req), 30))
            return res
                .status(429)
                .type("html")
                .send(page("Slow down", "<p>Too many attempts. Please wait a few minutes.</p>"));
        const row = (
            await q(
                "UPDATE verify_links SET used_at=now() WHERE token=$1 AND used_at IS NULL AND expires_at > now() RETURNING user_id",
                [token],
            )
        ).rows[0];
        const back = `<a class="btn discord" href="https://discord.com/channels/${ctx.guild.id}/${ctx.channels.verify || ""}">Open #verify in Discord</a>`;
        if (!row)
            return res
                .status(410)
                .type("html")
                .send(
                    page(
                        "Link expired",
                        `<p>This link was already used or has expired. Press <b>Verify</b> in #verify again to get a new one.</p>${back}`,
                    ),
                );
        const member = await ctx.guild.members.fetch(row.user_id).catch(() => null);
        if (!member)
            return res
                .type("html")
                .send(
                    page(
                        "Join the server first",
                        `<p>You need to be in ${esc(COMMUNITY_NAME)} to verify.</p><a class="btn discord" href="${esc(INVITE_URL)}">Join the server</a>`,
                    ),
                );
        setCookie(
            res,
            "fm_v",
            sign({
                uid: member.id,
                name: member.displayName,
                avatar: member.displayAvatarURL({ extension: "png", size: 128 }),
                exp: Date.now() + 20 * 60_000,
            }),
            1200,
        );
        res.redirect("/verify"); // keeps the token out of the address bar and history
    });

    r.post("/verify/submit", express.json({ limit: "4kb" }), async (req, res) => {
        const ip = clientIp(req);
        const fail = (error) => res.json({ ok: false, error });
        if (limited(ip)) return fail("Too many attempts. Please wait 10 minutes and try again.");
        const s = unsign(cookies(req).fm_v);
        if (!s) return fail("Your login expired. Refresh the page and try again.");
        const member = await ctx.guild.members.fetch(s.uid).catch(() => null);
        if (!member) return fail("You need to be in the server to verify.");
        if (!(await captchaOk(req.body?.captcha, ip))) return fail("Captcha failed. Please tick the box again.");

        const pc = await proxyCheck(ip);
        if (pc.bad) {
            await onVerifyFailed(ctx, member, {
                reason: "vpn",
                details: `VPN/proxy detected (${pc.type || "proxy"}, risk ${pc.risk}${pc.provider ? `, ${pc.provider}` : ""})`,
            });
            return fail("Please turn off your VPN or proxy and try again.");
        }
        const ipHash = hmac(`ip:${ip}`);
        const fpHash = /^[a-f0-9]{64}$/.test(req.body?.fp || "") ? hmac(`fp:${req.body.fp}`) : null;
        const devHash = cookies(req).fm_d ? hmac(`dev:${cookies(req).fm_d}`) : null;

        // alt check: any OTHER account that verified from the same connection, browser or device
        const matches = (
            await q(
                `SELECT user_id, ip_hash = $2 AS ip, fp_hash = $3 AS fp, device_hash = $4 AS dev
                                  FROM verifications
                                  WHERE user_id <> $1
                                    AND (ip_hash = $2 OR ($3::text IS NOT NULL AND fp_hash=$3) OR
                                         ($4::text IS NOT NULL AND device_hash=$4))`,
                [s.uid, ipHash, fpHash, devHash],
            )
        ).rows;
        const override = (await q("SELECT 1 FROM verify_overrides WHERE user_id=$1", [s.uid])).rows.length > 0;
        const alts = [];
        for (const m of matches) {
            const inGuild = await ctx.guild.members.fetch(m.user_id).catch(() => null);
            const banned = inGuild ? null : await ctx.guild.bans.fetch(m.user_id).catch(() => null);
            if (inGuild || banned)
                alts.push({
                    id: m.user_id,
                    banned: !!banned,
                    how: [m.ip && "same connection", m.dev && "same browser", m.fp && "same device"]
                        .filter(Boolean)
                        .join(", "),
                });
        }
        if (alts.length && !override) {
            await onVerifyFailed(ctx, member, { reason: "alt", alts, pc });
            return fail("Verification failed.");
        }
        await q(
            `INSERT INTO verifications (user_id, ip_hash, fp_hash, device_hash, country)
                 VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id) DO
                UPDATE SET ip_hash=$2, fp_hash= COALESCE ($3, verifications.fp_hash), device_hash= COALESCE ($4, verifications.device_hash), country=$5, verified_at=now()`,
            [s.uid, ipHash, fpHash, devHash, pc.country || null],
        );
        await onVerified(ctx, member, { pc, override, alts });
        res.json({ ok: true, back: `https://discord.com/channels/${ctx.guild.id}/${ctx.channels.general || ""}` });
    });
}
