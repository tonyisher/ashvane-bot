# First Mate — requirements log

Running list of everything agreed so far, so nothing gets lost before the build.

## Domains
- `capitano.minorsnetwork.net`: staff dashboard (Discord login) and verification page
- `transcripts.minorsnetwork.net`: shared transcript site for all bots (`/transcript/<id>`), branded per server

## Voice
- Existing VCs are renamed to **Music VC 1, 2, 3**. Music commands only work in these.
- **Join to Create** channel: joining makes a VC called "<name>'s VC" and moves the person into it.
  - These are normal VCs: screen share and voice activity allowed, no push-to-talk.
  - The channel is deleted as soon as the last person leaves.
  - Control panel (buttons): rename, lock/unlock, hide/unhide, user limit, permit/add, kick/remove, ban from VC, transfer ownership, claim if the owner left, delete.
  - Staff can join and manage any of these VCs.
  - Replaces VoiceMaster.

## Decisions (message 4)
- The server owner is Capitano (1570890960710148198). Tom (spyrolized, 874362396641198120) built the bot.
- `/credits`: "This bot was created by Tom" + a button to Tom's profile, visible only to the person who ran it.
- **Bypass** role: anyone given `*` or Owner automatically gets Bypass. Owners are NOT in the Staff ping role, so pinging Staff doesn't ping owners. Members can't ping owners; staff, or an owner who claimed the ticket, can.
- Only **Manager** (besides Owner/Co-Owner) may create or edit a role with Administrator.
- Quarantine: 1h, doubles for each repeat within 24h, resets after 24h clean. Removes every role that could undo it and hides all channels.
- Once verified, the verify channel is hidden. The honeypot always stays visible.
- Tiers: mobile-style S, A, B, C, D (no high/low), plus a tester role for each game mode. Covers The Hive, Zeqa, NetherGames, Swim.gg and other popular servers.
- XP: 15–25 per message, chat only (no voice XP).
- VPN/alt checks: as strict as possible (proxycheck + fingerprint + IP hash + account age).
- Ticket panel uses a **dropdown**. Tickets get renamed `claimed-<username>` when claimed. Admins can force-claim.
- Staff applications can be done in a private channel, in DMs or on the website. 15 questions are in CONTENT.md.
- Rename Staff/Retired staff to **Veteran** with an online-sourced icon.
- Match TierForge's competitive commands (to research). Add giveaways, a partnerships/ad poster, and Hall of Shame screenshots.
- Use the shared rhq Lavalink.
- Replace the #our-ad message with the new ad.

## Decisions (message 5)
- Tier game modes (12): Sword, Nodebuff, Sumo, Boxing, Bridge, BedWars, BedFight, SkyWars, Midfight, BUHC, SG, Gapple. Roles: `S Tier (Sword)` … `D Tier (Gapple)`, plus `<Mode> Tester`.
- Old HT1–HT5 roles were renamed to S–D (members kept them); LT roles deleted. Owner role renamed "Owner of Capitano" (logo cyan→purple).
- Vanity invite: discord.gg/capitanonet.
- **Boosters**: booster category + booster chat, sneak peeks, priority tickets. Any ticket opened by a Server Booster (including applications) gets a `!` prefix. Announced in staff changelog.
- **Server tag**: anyone wearing the server tag gets **Tag User** and levels up faster.
- **Partnerships** (ticket type): minimum 30 members. Staff buttons: *Our Ad* (posts our ad in a code block so it can be copied), *Accept as Partner* (applicant becomes representative + Partner role, bot says "accepted, ad will be posted shortly", applicant removed from the ticket and sent the transcript). Bot then asks staff to paste their ad, posts it in #partnerships, and confirms. `mp` = manual post. Transcript ends at the acceptance message (the posting steps are left out).
- Partnership ticket flow (message 9): the ticket opens first. Bot asks "Do you have a permanent invite link? Reply yes or no". If yes, it deletes those messages and asks for the link only (just the link, nothing else), then deletes the reply. Bot posts a summary embed with buttons and pings the **Partnership Manager** role. The claimer becomes the **representative**: bot says "I am your representative, please post your advertisement here". The posted partner ad includes "Representative: @applicant". Image ads come later.
- Logs: join/leave embeds with avatar + title, "Member #N", account creation date, "Risk of bot: Yes" when the account is under 7 days old (never shown to the user). Member edits: avatar, username, nickname, roles. Message, voice and server logs.
- Write topics for every channel.
- Ticket alert roles: Support Alerts (Helpers), Report Alerts, Tier Test Alerts, Admin Ticket Alerts, Application Alerts, plus Partnership Manager. Staff pick theirs in #staff-alerts. Each ticket type pings its alert role.
- Tier test tickets let the player schedule a time with the tester.
- Inactivity (all tickets and applications): after 24h with no messages, the bot posts a warning; 24h after that, it closes the ticket. No transcript is sent if the ticket has no messages.
- Only **Unverified** and **Member** (no separate Verified role). Member has a logo icon.
- Fix role capitalisation.
- The "Supports Commands" badge appears automatically once the bot has global slash commands registered.

## Already agreed (from earlier messages)
- Bot sits above Owner/Co-Owner. Only Owner + Co-Owner get Administrator. A `*` role at the very top bypasses all automod.
- Anyone else who gives a role Administrator: the change is undone, they're quarantined (staff roles removed + timeout), DM'd, and it's logged in staff change logs.
- Kick the deleted account `gole3m`. Delete the "gay" and "Braindead kid" roles.
- Replace Carl-bot, Arcane, VoiceMaster, CountBot and TierForge.
- Verification: everyone except owners gets Unverified (looping red/white gradient). The website runs reCAPTCHA, a VPN check and an alt check; alts fail silently and are logged.
- Tickets modelled on tickets.bot: Tier Test, General Support, Report a Player, Admin. Close-request auto-close after 12h, transcripts kept 90 days.
- Applications: Staff, Tier Tester, Content Creator. Staff roster channel gets a welcome post.
- Tier tests: automatic tier role, 1-day retest cooldown, rating pop-up, result image (winner skin left, loser right).
- Honeypot channel: name rotates twice a day from 120 names. Offences: kick → 7-day ban → permanent ban.
- 1v1 pings: 5 a day, 1 hour apart.
- Counting: ✅ correct / ❌ wrong (no reset), 🏆 and pin every 100.
- Levels 1–15; level 15 unlocks self-promo (2h slowmode). General chat has a 2s slowmode; staff are immune.
- Server and staff changelogs; a changelog post on every bot update.
- `/credits` (only visible to the person who ran it): "Created by Tom" with a link button.
- Dashboard: manage staff, add staff, post messages as the bot, read bot DMs, notes, a role guidebook, bot status.

## Update 2026-12-15 (evening)
- Tiers follow the mobile standard: High / Mid / Low for S, A, B, C, D. Role names like `High S Tier (Sword)`, never "HT1". Colours (Capitano): S brown, A green, B light blue, C darker blue, D soft yellow. Tier roles are created only when first awarded (keeps the server under Discord's 250-role cap); old holders moved to Mid.
- Role icons come from emoji.gg (flat "Icon" set): gold crown (Owner of Capitano), silver crown (Co-Owner), tools badge (Manager), code brackets (Developer), red shield (Admin), hammer (Moderator), lifebuoy (Helper), Minecraft diamond sword (Tier Tester), verified badge (Member), gear (First Mate), star (*), link chains (Partner / Partnership Manager), gem (Booster), red YouTube logo (Content Creator, which replaced Famous), pink badge (VIP), medal (Veteran). Script: tools/fetch-role-icons.mjs.
- setup-roles.js no longer overwrites colours or icons unless run with --colors / --icons, so Capitano can edit role colours in Discord.
- Bots can't edit their own role, so a separate hoisted "First Mate" display role (icon) sits right under the bot's managed role.
- vc-controls is the first channel in VOICE (Discord always lists text above voice).
- Live: tickets (panel, forms, claim/force-claim, close/reason, closerequest, add/remove/rename/transfer, inactivity, partnership flow, ratings), transcripts site, verification site, Join to Create + controls, counting, self-roles, staff alerts.

## Update 2026-12-16
- CountBot is no longer in the server (no member or bot found); First Mate is the only counter. Count continues from 708.
- 47 Minecraft item emojis added (scripts/add-emojis.js, additive only).
- New modules live: levels (/rank, /leaderboard, /setlevel; Level 5/10/15 roles), welcome cards (500 greetings, banner + avatar),
  tier test results (Give Result button in tier test tickets → result image, Capitano's "<letter> tier (<mode>)" role, #testing-results + DM; /tiers),
  giveaways (/giveaway start|end|reroll|list; level/role requirements, boosters 2 entries), applications (Staff 15 Q, Content Creator 5 Q; review in staff chat),
  music (own Lavalink 4.3.0 + youtube-plugin 1.18.2 at 127.0.0.1:2334, service first-mate-lavalink; /play /skip /stop /pause /loop /shuffle /volume /queue /unqueue /nowplaying).
- Lavalink settings are kept in /opt/first-mate/.vps-secrets so deploys keep them.
- Hive stats: on hold. Hive disabled all keyless API access (19 Nov 2026) and is not issuing new keys.
- Dashboard live at capitano.minorsnetwork.net/dashboard (src/web/dashboard.js, assets/web/dashboard.*). Discord login through the existing /verify/callback redirect; 12h session, staff re-checked every request, CSRF token on every change, 60 changes/min limit.
  Any staff: Overview (bot/server/VPS/service status + stats), Staff roster, Notes (team notes + private notes per member, pin/delete), Role guidebook (live roles, editable descriptions).
  Admin+: add/remove staff roles (only roles below your own; Administrator roles only for owners; welcome post in staff roster + staff changelog), Post as bot (embed, preview, role pings; @everyone owners only), Bot DMs (new dms module stores DMs; replies sent as the bot). Every action is logged in mod logs.
- Role names now match even if Capitano adds emojis or spacing (e.g. "⚪️  SW Tier Tester"), and refresh live on role changes.
- 2026-12-16 (late): #🎭・self-roles created under #welcome (hidden from Unverified) and its panel posted. New: /1v1 (5 pings/day, 1h apart; raw @1v1 over the limit deleted),
  ranked competitive (/challenge, /result with opponent confirm, Elo per mode, /comp profile|leaderboard|history, staff void|resolve|setelo; leaderboards panel in #comp-results),
  live tier test queue panel in #queue-list, Hall of Fame/Shame message context menus (Moderator+), music limited to Music VC 1-3, automatic changelog from data/changelog.json (bump "version" each update).
- Everyone (122 members, not the owner) switched to Unverified for re-verification; staff kept their roles. Announcement posted in #general and #verify (Unverified can't see #general).
- Verification no longer uses Discord login: the Verify button replies (only visible to the member) with a personal link /verify/<token> that works once and expires in 15 minutes; pressing Verify again replaces it. Opening it starts a 20-minute session and strips the token from the URL. Captcha, VPN and alt checks are unchanged. Discord login is now only used for the staff dashboard.
