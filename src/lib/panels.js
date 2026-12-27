// Posts a panel once and keeps it updated (message id stored in settings).
import { getSetting, setSetting } from "./db.js";
import { log } from "./logger.js";

export async function ensurePanel(ctx, key, channelKey, payload) {
    const ch = ctx.channel(channelKey);
    if (!ch) return log.warn(`panel ${key}: no channel ${channelKey}`);
    const id = await getSetting(`panel:${key}`);
    const existing = id ? await ch.messages.fetch(id).catch(() => null) : null;
    if (existing) return existing.edit(payload).catch((e) => log.error(`panel ${key} edit`, e));
    const m = await ch.send(payload);
    await setSetting(`panel:${key}`, m.id);
    return m;
}
