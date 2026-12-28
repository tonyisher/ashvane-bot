// Collects slash commands from modules, registers them globally (gives the "Supports Commands" badge),
// and routes interactions. Modules export:
//   commands: [{ data: SlashCommandBuilder, run(interaction, ctx) }]
//   buttons/selects/modals: { prefix: handler(interaction, ctx, ...args) }  — customId "prefix:arg1:arg2"
import { MessageFlags } from "discord.js";
import { ctx } from "./context.js";
import { log } from "./logger.js";

export async function registerCommands(client, modules) {
    const data = modules.flatMap((m) => (m.commands || []).map((c) => c.data.toJSON()));
    await client.application.commands.set(data);
    log.info(`Registered ${data.length} global commands`);
}

export async function handleInteraction(i, modules) {
    if (i.isChatInputCommand() || i.isAutocomplete() || i.isContextMenuCommand()) {
        for (const m of modules) {
            const cmd = (m.commands || []).find((c) => c.data.name === i.commandName);
            if (!cmd) continue;
            if (i.isAutocomplete()) return cmd.autocomplete?.(i, ctx);
            return safe(i, () => cmd.run(i, ctx));
        }
        return;
    }
    const kind = i.isButton() ? "buttons" : i.isAnySelectMenu() ? "selects" : i.isModalSubmit() ? "modals" : null;
    if (!kind) return;
    const [prefix, ...args] = i.customId.split(":");
    for (const m of modules) {
        const fn = m[kind]?.[prefix];
        if (fn) return safe(i, () => fn(i, ctx, ...args));
    }
}

async function safe(i, fn) {
    try {
        await fn();
    } catch (e) {
        log.error(`interaction ${i.customId || i.commandName}`, e);
        const msg = { content: "❌ Something went wrong. Staff have been notified.", flags: MessageFlags.Ephemeral };
        if (i.deferred || i.replied) await i.followUp(msg).catch(() => {});
        else await i.reply(msg).catch(() => {});
    }
}
