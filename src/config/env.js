// Environment variables. DISCORD_BOT_TOKEN and a working DATABASE_URL are required —
// the bot refuses to start without them. Every other variable is optional: the bot
// boots without it, degrades where it's used, and checkEnv() says so at startup.
import { log } from "../lib/logger.js";

export const DASHBOARD_URL = process.env.DASHBOARD_URL || "http://localhost:8820";
export const TRANSCRIPTS_URL = process.env.TRANSCRIPTS_URL || null; // falsy = transcripts are saved, but no share links
// The website (verification, staff dashboard, transcripts) runs inside the bot process by default.
// Set WEB_ENABLED=0 (or false/off/no) to serve it separately and disable the built-in one.
export const WEB_ENABLED = !/^(0|false|off|no)$/i.test(process.env.WEB_ENABLED ?? "1");

// Variables the bot cannot run without. checkEnv() exits when one is missing or the database is unreachable.
const REQUIRED = ["DISCORD_BOT_TOKEN", "DATABASE_URL"];

// [name, consequence when missing]
const OPTIONAL = [
    ["GUILD_ID", "the bot will attach to the first server it is in"],
    ["OWNER_USER_ID", "only the server owner counts as bot owner"],
    [
        "SESSION_SECRET",
        "cookies are signed with a per-boot random secret: dashboard logins and verification sessions reset on every restart",
    ],
    ["DASHBOARD_URL", `verification and dashboard links point to ${DASHBOARD_URL} (wrong behind a reverse proxy)`],
    ["TRANSCRIPTS_URL", 'ticket transcripts are still saved, but "View transcript" links are omitted'],
    ["DISCORD_CLIENT_ID", "Discord OAuth login cannot start: staff dashboard login is unavailable"],
    ["DISCORD_CLIENT_SECRET", "Discord OAuth token exchange fails: staff dashboard login is unavailable"],
    ["RECAPTCHA_SITE_KEY", "the verify page shows no captcha (bots can pass verification)"],
    ["RECAPTCHA_SECRET_KEY", "captcha checks always pass (bots can pass verification)"],
    ["PROXYCHECK_API_KEY", "VPN/proxy detection is skipped (VPN users can verify)"],
    ["CREDITS_NAME", '/credits replies "nothing here" instead of showing the creator'],
    ["CREDITS_USER_ID", "the /credits profile button breaks unless CREDITS_NAME is unset too (set both together)"],
    ["LAVALINK_PASSWORD", "music is disabled"],
    ["LAVALINK_HOST", "music connects to Lavalink on 127.0.0.1"],
    ["LAVALINK_PORT", "music connects to Lavalink on port 2334"],
    ["WEB_PORT", "the web server listens on port 8820"],
    ["BOT_NAME", 'branding falls back to "Ashvane"'],
    ["COMMUNITY_NAME", 'branding falls back to "Capitano\'s Network"'],
    ["INVITE_URL", "invite links fall back to https://discord.gg/capitanonet"],
];

/** Startup gate: exits when a required variable is missing or the database is unreachable,
 *  and warns about every missing optional variable with its consequence. */
export async function checkEnv() {
    const missing = REQUIRED.filter((name) => !process.env[name]);
    for (const name of missing) log.error(`env ${name} not set — the bot cannot start without it (see .env.example)`);
    if (missing.length) process.exit(1);
    await checkDb();

    const optionalMissing = OPTIONAL.filter(([name]) => !process.env[name]);
    for (const [name, consequence] of optionalMissing) log.warn(`env ${name} not set — ${consequence}`);
    if (optionalMissing.length)
        log.warn(
            `env: ${optionalMissing.length} optional variable(s) missing; the bot starts anyway (consequences above)`,
        );
    else log.info("env: all optional variables set");
}

/** The bot needs a reachable PostgreSQL: fail fast here with a clear message instead of failing on the first query. */
async function checkDb() {
    const start = Date.now();
    try {
        const { q } = await import("../lib/db.js");
        await Promise.race([
            q("SELECT 1"),
            new Promise((_, reject) => {
                const t = setTimeout(() => reject(new Error("no response within 10s")), 10_000);
                t.unref?.();
            }),
        ]);
        log.info(`env: database connection OK (${Date.now() - start}ms)`);
    } catch (e) {
        log.error(`env DATABASE_URL is not working — ${e.message}. The bot cannot start without a working database.`);
        process.exit(1);
    }
}
