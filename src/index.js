// Ashvane — entry point.
import 'dotenv/config';
import { Client, GatewayIntentBits as I, Partials, Events, ActivityType } from 'discord.js';
import { db, migrate } from './lib/db.js';
import { ctx } from './lib/context.js';
import { registerCommands, handleInteraction } from './lib/commands.js';
import { log } from './lib/logger.js';
import { COMMUNITY_NAME } from './config/brand.js';
import { checkEnv, WEB_ENABLED } from './config/env.js';

import security from './modules/security.js';
import honeypot from './modules/honeypot.js';
import logs from './modules/logs.js';
import credits from './modules/credits.js';
import voice from './modules/voice.js';
import counting from './modules/counting.js';
import rolesPanels from './modules/roles-panels.js';
import tickets from './modules/tickets.js';
import verification from './modules/verification.js';
import levels from './modules/levels.js';
import welcome from './modules/welcome.js';
import tiertests from './modules/tiertests.js';
import giveaways from './modules/giveaways.js';
import applications from './modules/applications.js';
import music from './modules/music.js';
import dms from './modules/dms.js';
import community from './modules/community.js';
import competitive from './modules/competitive.js';
import { startWeb } from './web/server.js';

const MODULES = [security, honeypot, logs, credits, voice, counting, rolesPanels, tickets, verification, levels, welcome, tiertests, giveaways, applications, music, dms, community, competitive];
ctx.modules = MODULES.map((m) => m.name);
await checkEnv(); // exits if the bot token or database is missing/unreachable; logs what else is missing

const client = new Client({
  intents: [
    I.Guilds, I.GuildMembers, I.GuildModeration, I.GuildMessages, I.MessageContent, I.GuildVoiceStates,
    I.GuildExpressions, I.GuildWebhooks, I.GuildInvites, I.DirectMessages, I.GuildMessageReactions,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.User, Partials.Reaction],
  allowedMentions: { parse: ['users'], repliedUser: false },
});

client.once(Events.ClientReady, async (c) => {
  log.info(`Logged in as ${c.user.tag}`);
  await migrate();
  await ctx.load(client);
  for (const m of MODULES) if (m.init) await Promise.resolve().then(() => m.init(client, ctx)).catch((e) => log.error(`init ${m.name}`, e)); // one broken module must not stop the rest
  if (WEB_ENABLED) startWeb(ctx);
  else log.warn('env WEB_ENABLED=0 — built-in website disabled: verification, staff dashboard and transcript pages are not served by this process');
  await registerCommands(client, MODULES);
  c.user.setPresence({ status: 'online', activities: [{ name: COMMUNITY_NAME, type: ActivityType.Watching }] });
  log.info(`Ready: ${MODULES.length} modules`);
});

client.on(Events.InteractionCreate, (i) => handleInteraction(i, MODULES).catch((e) => log.error('interaction', e)));
client.on('error', (e) => log.error('client', e));
for (const ev of [Events.GuildRoleCreate, Events.GuildRoleUpdate, Events.GuildRoleDelete]) client.on(ev, () => { if (ctx.guild) ctx.refreshRoles(); }); // follow Capitano's renames live
process.on('unhandledRejection', (e) => log.error('unhandledRejection', e));

for (const m of MODULES) if (m.events) for (const [ev, fn] of Object.entries(m.events)) {
  client.on(ev, (...a) => Promise.resolve(fn(...a, ctx)).catch((e) => log.error(`${m.name}:${ev}`, e)));
}

async function shutdown() { log.info('Shutting down'); await client.destroy(); await db.end(); process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);

for (const m of MODULES) if (m.setup) { try { m.setup(client, ctx); } catch (e) { log.error(`setup ${m.name}`, e); } }
client.login(process.env.DISCORD_BOT_TOKEN);
