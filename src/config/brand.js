// Central branding. Override via environment variables to re-skin the bot without code changes.
export const BOT_NAME = process.env.BOT_NAME || 'Ashvane';
export const COMMUNITY_NAME = process.env.COMMUNITY_NAME || "Capitano's Network";
export const INVITE_URL = process.env.INVITE_URL || 'https://discord.gg/capitanonet';
export const SERVER_LINK = `[${COMMUNITY_NAME}](${INVITE_URL})`;
export const FOOTER_TEXT = `${BOT_NAME} • ${COMMUNITY_NAME}`;
export const BOT_USER_AGENT = `${BOT_NAME.replace(/[^a-z0-9]+/gi, '') || 'Ashvane'}/1.0`;
