// Role takeover for the configured server.
//   node scripts/setup-roles.js           -> dry run: prints every change, touches nothing
//   node scripts/setup-roles.js --apply   -> makes the changes
// Safe to run again: it matches roles by ID/name and only changes what differs.
// Capitano now manages the layout himself: these scripts would overwrite his changes.
if (!process.argv.includes("--overwrite-capitanos-changes")) {
    console.log("Blocked: this script would undo Capitano's own changes to the server.");
    process.exit(1);
}
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { DELETE_ROLES, ROLES } from "../src/config/roles.js";

const APPLY = process.argv.includes("--apply");
const G = process.env.GUILD_ID;
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const ICONS = path.resolve("assets", "role-icons");
const log = (...a) => console.log(APPLY ? "[APPLY]" : "[DRY]", ...a);
const hexInt = (h) => parseInt(h.replace("#", ""), 16);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const guild = await rest.get(Routes.guild(G));
const enhanced = guild.features.includes("ENHANCED_ROLE_COLORS");
const canIcons = guild.features.includes("ROLE_ICONS");
console.log(`Guild ${guild.name} | boost tier ${guild.premium_tier} | gradients ${enhanced} | role icons ${canIcons}`);

let roles = await rest.get(Routes.guildRoles(G));
const byId = new Map(roles.map((r) => [r.id, r]));
const me = await rest.get(Routes.user("@me"));
const botMember = await rest.get(Routes.guildMember(G, me.id));
const botTop = Math.max(...botMember.roles.map((id) => byId.get(id)?.position ?? 0));
const botRole = roles.find((r) => r.tags?.bot_id === me.id);

// members (needs Server Members intent turned on for the bot)
const members = [];
for (let after = "0"; ; ) {
    const page = await rest.get(Routes.guildMembers(G), { query: new URLSearchParams({ limit: "1000", after }) });
    members.push(...page);
    if (page.length < 1000) break;
    after = page.at(-1).user.id;
}
console.log(`${roles.length} roles, ${members.length} members, bot top role position ${botTop}\n`);

const problems = [];
const resolved = new Map(); // key -> role id (or 'NEW:key' in dry run)

function body(cfg) {
    const b = { name: cfg.name, hoist: !!cfg.hoist, mentionable: !!cfg.mentionable };
    if (cfg.perms !== undefined) b.permissions = cfg.perms.toString();
    if (cfg.colors && enhanced)
        b.colors = {
            primary_color: hexInt(cfg.colors[0]),
            secondary_color: hexInt(cfg.colors[1]),
            tertiary_color: null,
        };
    else if (cfg.colors) b.color = hexInt(cfg.colors[0]);
    else if (cfg.color) b.color = hexInt(cfg.color);
    else b.color = 0;
    if (canIcons && cfg.icon) {
        b.icon = "data:image/png;base64," + fs.readFileSync(path.join(ICONS, cfg.icon)).toString("base64");
        b.unicode_emoji = null;
    } else if (canIcons && cfg.emoji) {
        b.unicode_emoji = cfg.emoji;
        b.icon = null;
    }
    return b;
}
function diff(role, b) {
    const d = [];
    if (role.name !== b.name) d.push(`name "${role.name}" → "${b.name}"`);
    if (b.permissions !== undefined && role.permissions !== b.permissions) d.push("permissions");
    if (b.hoist !== undefined && role.hoist !== b.hoist) d.push(`hoist ${b.hoist}`);
    if (role.mentionable !== b.mentionable) d.push(`mentionable ${b.mentionable}`);
    if (b.colors) {
        const c = role.colors || {};
        if (c.primary_color !== b.colors.primary_color || c.secondary_color !== b.colors.secondary_color)
            d.push("gradient");
    } else if (b.color !== undefined && role.color !== b.color) d.push("colour");
    if (b.icon && b.icon.startsWith("data:")) d.push("icon");
    if (b.unicode_emoji && role.unicode_emoji !== b.unicode_emoji) d.push(`emoji ${b.unicode_emoji}`);
    return d;
}

// ---- 1. create / update roles ----
for (const cfg of ROLES) {
    let role;
    if (cfg.managedBooster) role = roles.find((r) => r.tags && "premium_subscriber" in r.tags);
    else
        role =
            (cfg.from || []).map((id) => byId.get(id)).find(Boolean) ||
            roles.find((r) => r.name === cfg.name && !r.managed);
    const b = body(cfg);
    if (cfg.managedBooster) {
        delete b.permissions;
        delete b.hoist;
        if (!role) {
            problems.push("No Server Booster role found (does the server have boosts?)");
            continue;
        }
    }

    if (role && role.position >= botTop && !cfg.aboveBot)
        problems.push(
            `"${role.name}" is above the bot's role, so the bot can't edit it. Move the ${process.env.BOT_NAME || "Ashvane"} role higher.`,
        );
    if (!role && cfg.onDemand) continue; // tier roles are created by the bot when first awarded
    if (role) {
        // colours and icons are only pushed when asked, so staff can edit them in Discord without the script undoing it
        if (!process.argv.includes("--colors")) {
            delete b.colors;
            delete b.color;
        }
        if (!process.argv.includes("--icons")) delete b.icon;
    }
    if (!role) {
        log(`CREATE  ${cfg.name}`);
        if (APPLY) {
            role = await rest.post(Routes.guildRoles(G), { body: b });
            roles.push(role);
            byId.set(role.id, role);
        }
        resolved.set(cfg.key, role ? role.id : `NEW:${cfg.key}`);
    } else {
        const d = diff(role, b);
        if (d.length) {
            log(`UPDATE  ${role.name}: ${d.join(", ")}`);
            if (APPLY && role.position < botTop) await rest.patch(Routes.guildRole(G, role.id), { body: b });
        }
        resolved.set(cfg.key, role.id);
    }

    // merge extra source roles into this one
    for (const extra of (cfg.from || []).slice(1)) {
        const er = byId.get(extra);
        if (!er || !role) continue;
        const holders = members.filter((m) => m.roles.includes(extra));
        log(`MERGE   "${er.name}" → "${cfg.name}" (${holders.length} members), then delete "${er.name}"`);
        if (APPLY) {
            for (const m of holders) {
                await rest.put(Routes.guildMemberRole(G, m.user.id, role.id));
                await sleep(250);
            }
            await rest.delete(Routes.guildRole(G, extra));
        }
    }
}

// ---- 2. delete unwanted roles ----
for (const [id, name] of Object.entries(DELETE_ROLES)) {
    const r = byId.get(id);
    if (!r) continue;
    log(`DELETE  ${name} (${members.filter((m) => m.roles.includes(id)).length} members)`);
    if (APPLY) await rest.delete(Routes.guildRole(G, id));
}

// ---- 3. order ----
const order = [];
const top = ROLES.filter((c) => c.aboveBot).map((c) => resolved.get(c.key));
const rest_ = ROLES.filter((c) => !c.aboveBot)
    .map((c) => resolved.get(c.key))
    .filter(Boolean);
log(
    `ORDER   ${[
        ...top.map(() => "*"),
        botRole?.name || process.env.BOT_NAME || "Ashvane",
        ...ROLES.filter((c) => !c.aboveBot)
            .slice(0, 10)
            .map((c) => c.name),
    ].join(" > ")} > … (${rest_.length} roles)`,
);
if (APPLY) {
    // bottom-up positions starting at 1, everything below the bot
    const ids = [...rest_].reverse().filter((id) => !id.startsWith("NEW:"));
    ids.forEach((id, i) => order.push({ id, position: i + 1 }));
    await rest.patch(Routes.guildRoles(G), { body: order });
}

if (problems.length) {
    console.log("\nPROBLEMS:");
    for (const p of new Set(problems)) console.log(" - " + p);
}
console.log(APPLY ? "\nDone." : "\nDry run only. Nothing was changed. Run with --apply to make these changes.");
