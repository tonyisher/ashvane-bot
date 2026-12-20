// Target channel layout. `id` = existing channel to reuse (keeps history); no id = create.
// access (category level):  start | members | boosters | staff | logs | tickets
// mode (channel level):     chat | readonly | panel | staffpost | honeypot | verify | ...
// Roles are referenced by their name in src/config/roles.js.
export const CAT = (label) => `✧ ─── · ${label} · ─── ✧`;
export const TOP = '╭・', MID = '├・', END = '╰・';

export const LAYOUT = [
  { cat: CAT('START HERE'), access: 'start', channels: [
    { id: '1574445597862137896', key: 'rules', name: 'rules', emoji: '📜', mode: 'readonly',
      topic: 'Read these before chatting. Breaking them can get you warned, timed out or banned.' },
    { key: 'verify', name: 'verify', emoji: '✅', mode: 'verify',
      topic: 'Click Verify to get access to the server. Takes 10 seconds.' },
    { id: '1573681249057513494', key: 'welcome', name: 'welcome', emoji: '👋', mode: 'readonly',
      topic: 'Say hi to everyone who just joined Capitano\'s Network!' },
    { key: 'honeypot', name: 'do-not-type-here', emoji: '🚫', mode: 'honeypot',
      topic: '⚠️ Do NOT send anything in this channel. Messages here are automatically punished.' },
  ] },

  { cat: CAT('INFORMATION'), access: 'members', channels: [
    { key: 'tickets', name: 'tickets', emoji: '🎫', mode: 'panel', topic: 'Need help? Open a ticket from the dropdown below.' },
    { key: 'applications', name: 'applications', emoji: '📝', mode: 'panel', topic: 'Apply for Staff, Tier Tester or Content Creator.' },
    { key: 'boosterperks', name: 'booster-perks', emoji: '💎', mode: 'readonly', topic: 'Everything you get for boosting Capitano\'s Network.' },
    { key: 'selfroles', name: 'self-roles', emoji: '🎭', mode: 'panel', topic: 'Pick your device, region, pronouns and pings.' },
    { key: 'faq', name: 'faq', emoji: '❓', mode: 'readonly', topic: 'Answers to the most common questions.' },
    { id: '1575025468917293056', key: 'partnerships', name: 'partnerships', emoji: '🤝', mode: 'staffpost', topic: 'Our partnered servers. Want to partner? Open a Partnership ticket.' },
    { id: '1575526683686084638', key: 'ourad', name: 'our-ad', emoji: '🌐', mode: 'readonly', topic: 'Our server ad. Copy it and share it anywhere.' },
  ] },

  { cat: CAT('IMPORTANT'), access: 'members', channels: [
    { id: '1574458554901864559', key: 'announcements', name: 'announcements', emoji: '📢', mode: 'staffpost', topic: 'Official announcements from Capitano\'s Network.' },
    { id: '1573712217269080195', key: 'news', name: 'news', emoji: '📰', mode: 'staffpost', topic: 'Server and Minecraft Bedrock news.' },
    { id: '1574917858440249417', key: 'polls', name: 'polls', emoji: '📊', mode: 'staffpost', topic: 'Vote on what happens next.' },
    { id: '1574852147911205144', key: 'uploads', name: 'uploads', emoji: '🎬', mode: 'staffpost', topic: 'Capitano\'s latest uploads.' },
    { id: '1574263338932772966', key: 'giveaways', name: 'giveaways', emoji: '🎁', mode: 'staffpost', topic: 'Giveaways. Click the button on a giveaway to enter.' },
    { key: 'boosts', name: 'boosts', emoji: '🚀', mode: 'staffpost', topic: 'Thank you to everyone who boosts the server!' },
    { id: '1573917571844014174', key: 'halloffame', name: 'hall-of-fame', emoji: '🌟', mode: 'staffpost', topic: 'The best of the best.' },
    { id: '1573917628932559000', key: 'hallofshame', name: 'hall-of-shame', emoji: '💀', mode: 'staffpost', topic: 'People who thought breaking the rules was a good idea.' },
    { key: 'changelog', name: 'changelog', emoji: '📝', mode: 'staffpost', topic: `Every change to the server and to ${process.env.BOT_NAME || 'Ashvane'}.` },
  ] },

  { cat: CAT('COMMUNITY'), access: 'members', channels: [
    { id: '1573710400883658812', key: 'general', name: 'general', emoji: '💬', mode: 'chat', slow: 2, topic: 'Main chat. Keep it chill and follow the rules.' },
    { key: 'stats', name: 'stats', emoji: '📊', mode: 'panel', topic: 'Check any player\'s Hive stats with the buttons below.' },
    { id: '1573714607606861976', key: 'request1v1', name: 'request-1v1', emoji: '⚔️', mode: 'chat', slow: 0, topic: 'Use /1v1 to find an opponent. Max 5 pings a day, 1 hour apart.' },
    { id: '1573711781610913862', key: 'clips', name: 'clips-media', emoji: '📸', mode: 'chat', slow: 30, topic: 'Show off your best clips and screenshots.' },
    { id: '1574445012186431498', key: 'videoideas', name: 'video-ideas', emoji: '💡', mode: 'chat', topic: 'Suggest video ideas for Capitano.' },
    { id: '1574444557695848558', key: 'counting', name: 'counting', emoji: '🔢', mode: 'chat', topic: 'Count up one number at a time. No counting twice in a row.' },
    { id: '1574860663988297839', key: 'selfpromo', name: 'self-promotion', emoji: '📣', mode: 'level15', slow: 7200, topic: 'Reach Level 15 to post here. One post every 2 hours.' },
    { id: '1574980060149190777', key: 'findpacks', name: 'find-packs', emoji: '📁', mode: 'chat', topic: 'Looking for a texture pack? Ask here.' },
    { id: '1573917890267320330', key: 'levelup', name: 'level-up', emoji: '🆙', mode: 'readonly', topic: 'Level-up announcements.' },
    { id: '1575018164398329929', key: 'thumbmaker', name: 'thumbnail-maker', emoji: '🪄', mode: 'thumbmaker', topic: 'Thumbnail Makers only. Request a thumbnail with a ticket.' },
    { id: '1575018282757394483', key: 'thumbshowcase', name: 'thumbnail-showcase', emoji: '🖼️', mode: 'thumbmaker', topic: 'Finished thumbnails from our Thumbnail Makers.' },
  ] },

  { cat: CAT('BOOSTERS'), access: 'boosters', channels: [
    { key: 'boosterchat', name: 'booster-chat', emoji: '💎', mode: 'chat', topic: 'Thank you for boosting! Private chat for boosters.' },
    { key: 'sneakpeeks', name: 'sneak-peeks', emoji: '👀', mode: 'staffpost', topic: 'See what\'s coming before anyone else.' },
    { id: '1574262829224296508', key: 'vipchat', name: 'vip-chat', emoji: '👑', mode: 'vip', topic: 'VIP-only chat.' },
  ] },

  { cat: CAT('TIER TESTING'), access: 'members', channels: [
    { id: '1573916378077855847', key: 'tiertestinfo', name: 'tiertest-info', emoji: '📋', mode: 'readonly', topic: 'How tier testing works: modes, tiers D to S, cooldowns.' },
    { id: '1573915932454166638', key: 'requesttest', name: 'request-test', emoji: '📝', mode: 'panel', topic: 'Request a tier test from the dropdown below.' },
    { id: '1574447853143728218', key: 'queue', name: 'queue-list', emoji: '🎟️', mode: 'readonly', topic: 'Live tier test queue.' },
    { id: '1573916430552793268', key: 'results', name: 'testing-results', emoji: '🏆', mode: 'readonly', topic: 'Tier test results.' },
    { id: '1577029813070462996', key: 'tiertestnews', name: 'tiertest-news', emoji: '🎞️', mode: 'staffpost', topic: 'Tier testing updates.' },
  ] },

  { cat: CAT('COMPETITIVE'), access: 'members', channels: [
    { id: '1574811553063108760', key: 'comprules', name: 'comp-rules', emoji: '📃', mode: 'readonly', topic: 'Competitive rules. Read before joining a comp.' },
    { id: '1574812150478938142', key: 'compchat', name: 'comp-chat', emoji: '💬', mode: 'chat', topic: 'Talk comps, teams and matches.' },
    { id: '1574812218141319198', key: 'compchallenges', name: 'comp-challenges', emoji: '⚔️', mode: 'readonly', topic: 'Open challenges. Use /challenge in comp-cmd.' },
    { id: '1574812315876851864', key: 'compresults', name: 'comp-results', emoji: '🏁', mode: 'readonly', topic: 'Match results and the leaderboard.' },
    { id: '1574820806025019392', key: 'compcmd', name: 'comp-cmd', emoji: '💭', mode: 'chat', topic: 'Use competitive commands here.' },
  ] },

  // Discord always lists text channels above voice channels, so vc-controls goes first.
  { cat: CAT('VOICE'), id: '1573681249057513493', access: 'members', channels: [
    { key: 'vccontrols', name: 'vc-controls', emoji: '🎛️', mode: 'panel', topic: 'Control your Join to Create voice channel.' },
    { key: 'jtc', name: 'Join to Create', emoji: '➕', type: 2, mode: 'voice' },
    { id: '1573979716568875178', key: 'music1', name: 'Music VC 1', emoji: '🎵', type: 2, mode: 'voice' },
    { id: '1574812403689062491', key: 'music2', name: 'Music VC 2', emoji: '🎵', type: 2, mode: 'voice' },
    { id: '1574261659789303849', key: 'music3', name: 'Music VC 3', emoji: '🎵', type: 2, mode: 'voice' },
  ] },

  { cat: CAT('OPEN TICKETS'), id: '1574458223363235840', access: 'tickets', channels: [] },
  { cat: CAT('APPLICATIONS'), access: 'tickets', channels: [] },

  { cat: CAT('STAFF'), id: '1573688735424450792', access: 'staff', channels: [
    { id: '1573688776692342814', key: 'staffchat', name: 'staff-chat', emoji: '💬', mode: 'chat', topic: 'Staff chat.' },
    { key: 'staffnews', name: 'staff-news', emoji: '📣', mode: 'staffpost', topic: 'Important notices for staff. Read every post.' },
    { key: 'staffchangelog', name: 'staff-changelog', emoji: '📝', mode: 'staffpost', topic: 'What changed for staff: commands, rules, roles.' },
    { key: 'staffroster', name: 'staff-roster', emoji: '📋', mode: 'readonly', topic: 'Current staff team and new staff welcomes.' },
    { key: 'staffalerts', name: 'staff-alerts', emoji: '🔔', mode: 'panel', topic: 'Choose which ticket alerts you get pinged for.' },
    { id: '1573980132979515442', key: 'botcmds', name: 'bot-commands', emoji: '🤖', mode: 'chat', topic: `Use ${process.env.BOT_NAME || 'Ashvane'} commands here.` },
    // (Staff VC is voice, so it is always listed last)
    { id: '1573688958712283239', key: 'staffvc', name: 'Staff VC', emoji: '🔊', type: 2, mode: 'voice' },
  ] },

  { cat: CAT('LOGS'), id: '1573717977138860182', access: 'logs', channels: [
    { id: '1573717979462504488', key: 'log:joinleave', name: 'join-leave-logs', emoji: '📥', mode: 'log', topic: 'Members joining and leaving.' },
    { id: '1573717981526098093', key: 'log:member', name: 'member-logs', emoji: '👤', mode: 'log', topic: 'Avatar, username, nickname and role changes.' },
    { id: '1573717982369292379', key: 'log:message', name: 'message-logs', emoji: '💬', mode: 'log', topic: 'Edited and deleted messages.' },
    { id: '1573717983845687301', key: 'log:voice', name: 'voice-logs', emoji: '🔊', mode: 'log', topic: 'Voice joins, leaves and moves.' },
    { id: '1573717991676313730', key: 'log:server', name: 'server-logs', emoji: '⚙️', mode: 'log', topic: 'Channel, role, emoji and server setting changes.' },
    { key: 'log:mod', name: 'mod-logs', emoji: '🔨', mode: 'log', topic: 'Bans, kicks, timeouts, warnings.' },
    { key: 'log:security', name: 'security-logs', emoji: '🛡️', mode: 'log', topic: 'Anti-nuke, anti-raid, honeypot and quarantine actions.' },
    { key: 'log:verify', name: 'verification-logs', emoji: '✅', mode: 'log', topic: 'Verification passes and failures.' },
    { key: 'log:tickets', name: 'ticket-logs', emoji: '🎫', mode: 'log', topic: 'Ticket opens, claims, closes and transcripts.' },
  ] },
];

// Removed: empty WELCOME category, extra voice channels, old TierForge tickets (archived to data/legacy-tickets first).
export const DELETE_CHANNELS = {
  '1573713125461467166': 'WELCOME category (empty after move)',
  '1574261536275562516': 'duo (voice)',
  '1574261762847539221': '1v1 (voice)',
  '1574941309423329374': '2v2 (voice)',
  '1573695026280530060': 'old IMPORTANT category (empty)',
  '1573681249057513492': 'old COMMUNITY category (empty)',
  '1573915746952814673': 'old TIER TESTING category (empty)',
  '1574810326862401566': 'old COMPETITIVE category (empty)',
};
export const ARCHIVE_AND_DELETE = ['1575977648062996630', '1576599351113945304', '1577040896954728598'];
