# Ashvane

All-in-one Discord bot for Capitano's Network (customizable branding): security, verification website, tickets + transcripts,
tier tests, levels, welcome cards, giveaways, applications, music, competitive, staff dashboard and more.

## Hosting it yourself
1. Install Node.js 22+, PostgreSQL and Java 21 (Java is only for music / Lavalink).
2. Create a bot at https://discord.com/developers/applications and turn on all Privileged Gateway Intents.
3. Copy `.env.example` to `.env`. Two values are required: `DISCORD_BOT_TOKEN` and a working `DATABASE_URL` (the bot verifies the database connection on startup and refuses to start without it) — every other variable is optional: the bot starts without it, logs exactly what won't work, and degrades gracefully (no captcha, no VPN check, first server instead of `GUILD_ID`, and so on).
4. `npm install`
5. `node src/index.js` (or use `deploy/ashvane.service` with systemd).
6. Branding is customizable via env vars: `BOT_NAME` (default `Ashvane`), `COMMUNITY_NAME` (default `Capitano's Network`), `INVITE_URL`.
6. Music: run Lavalink 4 with the youtube-plugin on the host/port/password from `.env` (without `LAVALINK_PASSWORD` music is simply disabled).
7. The website runs inside the bot process and listens on 127.0.0.1:8820. Put a reverse proxy (e.g. Caddy) in front for your domains. Hosting it separately? Set `WEB_ENABLED=0` in `.env` to turn the built-in one off.

`data/channels.json` maps the bot's channel names to your server's channel IDs. `SPEC.md` lists every feature.
Never share your `.env` file.

This project is built upon the bot _First Mate_ (made by Tom @spyrolized)
