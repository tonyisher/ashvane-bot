// Counting: ✅ correct, ❌ wrong (count does NOT reset), no counting twice in a row, 🏆 + pin every 100.
import { getSetting, setSetting } from "../lib/db.js";
import { log } from "../lib/logger.js";

let state = null; // { current, lastUser }
let queue = Promise.resolve(); // process messages one at a time so two people can't take the same number

async function bootstrap(ctx) {
    state = await getSetting("counting");
    if (state) return;
    // carry on from the old counting bot: last plain number sent in the channel
    const ch = ctx.channel("counting");
    const msgs = ch ? await ch.messages.fetch({ limit: 100 }).catch(() => null) : null;
    const last = msgs?.find((m) => !m.author.bot && /^\d+$/.test(m.content.trim()));
    state = { current: last ? parseInt(last.content.trim(), 10) : 0, lastUser: last?.author.id ?? null };
    await setSetting("counting", state);
    log.info(`Counting continues from ${state.current}`);
}

function onMessage(msg, ctx) {
    if (!msg.guild || msg.channelId !== ctx.channels.counting || msg.author.bot) return;
    const m = msg.content.trim().match(/^(\d+)\b/);
    if (!m) return; // normal chat is allowed
    queue = queue
        .then(async () => {
            const n = parseInt(m[1], 10);
            const correct = n === state.current + 1 && msg.author.id !== state.lastUser;
            if (!correct) {
                await msg.react("❌").catch(() => {});
                if (msg.author.id === state.lastUser && n === state.current + 1) {
                    await msg
                        .reply({
                            content:
                                "You can't count twice in a row, let someone else go! Next number is still **" +
                                (state.current + 1) +
                                "**.",
                        })
                        .then((r) => setTimeout(() => r.delete().catch(() => {}), 8000))
                        .catch(() => {});
                }
                return;
            }
            state = { current: n, lastUser: msg.author.id };
            await setSetting("counting", state);
            await msg.react("✅").catch(() => {});
            if (n % 100 === 0) {
                await msg.react("🏆").catch(() => {});
                await msg.pin().catch(() => {});
            }
        })
        .catch((e) => log.error("counting", e));
}

export default {
    name: "counting",
    async init(client, ctx) {
        await bootstrap(ctx);
    },
    events: { messageCreate: onMessage },
};
