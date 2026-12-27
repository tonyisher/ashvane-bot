# Ashvane

All-in-one Discord bot for Capitano's Network (customizable branding): security, verification website, tickets + transcripts,
tier tests, levels, welcome cards, giveaways, applications, music, competitive, staff dashboard and more.

## Hosting it yourself
1. Install Node.js 22+, PostgreSQL and Java 21 (Java is only for music / Lavalink).
2. Create a bot at https://discord.com/developers/applications and turn on all Privileged Gateway Intents.
3. Copy `.env.example` to `.env` and fill in every value (bot token, client secret, database, reCAPTCHA, proxycheck.io key...).
4. `npm install`
5. `node src/index.js` (or use `deploy/ashvane.service` with systemd).
6. Branding is customizable via env vars: `BOT_NAME` (default `Ashvane`), `COMMUNITY_NAME` (default `Capitano's Network`), `INVITE_URL`.
6. Music: run Lavalink 4 with the youtube-plugin on the host/port/password from `.env`.
7. The website listens on 127.0.0.1:8820. Put a reverse proxy (e.g. Caddy) in front for your domains.

`data/channels.json` maps the bot's channel names to your server's channel IDs. `SPEC.md` lists every feature.
Never share your `.env` file.

This project is built upon the bot _First Mate_ (made by Tom @spyrolized)
