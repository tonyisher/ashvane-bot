import pg from "pg";
import { log } from "./logger.js";

export const db = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 30_000,
});
export const q = (text, params) => db.query(text, params);

// pg-pool emits 'error' on the Pool when an IDLE client errors (e.g. DB restart); with no listener,
// EventEmitter throws and crashes the process. Log it and let the pool evict the dead client.
db.on("error", (e) => log.error("pg pool", e));

/** Run fn(client) inside a transaction. Rolls back on any error; always releases the client. */
export async function tx(fn) {
    const client = await db.connect();
    try {
        await client.query("BEGIN");
        const out = await fn(client);
        await client.query("COMMIT");
        return out;
    } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
    } finally {
        client.release();
    }
}

// Simple settings store (JSON values)
export async function getSetting(key, fallback = null) {
    const r = await q("SELECT value FROM settings WHERE key = $1", [key]);
    return r.rows[0] ? r.rows[0].value : fallback;
}
export async function setSetting(key, value) {
    await q(
        "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [key, JSON.stringify(value)],
    );
}

export async function migrate() {
    await q(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS quarantines (
      user_id TEXT PRIMARY KEY,
      active BOOLEAN NOT NULL DEFAULT FALSE,
      until TIMESTAMPTZ,
      offences INT NOT NULL DEFAULT 0,
      last_offence TIMESTAMPTZ,
      saved_roles JSONB NOT NULL DEFAULT '[]',
      reason TEXT
    );
    CREATE TABLE IF NOT EXISTS honeypot_offences (
      user_id TEXT PRIMARY KEY, count INT NOT NULL DEFAULT 0, last_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS temp_bans (
      user_id TEXT PRIMARY KEY, until TIMESTAMPTZ NOT NULL, reason TEXT
    );
    CREATE TABLE IF NOT EXISTS mod_cases (
      id SERIAL PRIMARY KEY, user_id TEXT NOT NULL, moderator_id TEXT, action TEXT NOT NULL,
      reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}
