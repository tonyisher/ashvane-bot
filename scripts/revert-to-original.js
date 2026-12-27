// Puts the server back to the 17:55 scan (before Ashvane). Dry run by default; --apply to do it.
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const APPLY = process.argv.includes("--apply");
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const BOT = process.env.DISCORD_APPLICATION_ID;
const O = JSON.parse(
    fs
        .readFileSync(
            process.env.REVERT_BACKUP_PATH ||
                "data/backups/ORIGINAL before Ashvane (2026-12-15 17-55)/Full Raw Data.json",
            "utf8",
        )
        .replace(/^﻿/, ""),
);
const log = (...a) => console.log(APPLY ? "[APPLY]" : "[DRY]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tryDo = async (what, fn) => {
    try {
        if (APPLY) return await fn();
    } catch (e) {
        console.log("  ! failed:", what, e.status || "", e.message);
    }
};

let roles = await rest.get(Routes.guildRoles(G));
let channels = await rest.get(Routes.guildChannels(G));
const members = [];
for (let after = "0"; ; ) {
    const b = await rest.get(Routes.guildMembers(G), { query: new URLSearchParams({ limit: "1000", after }) });
    members.push(...b);
    if (b.length < 1000) break;
    after = b.at(-1).user.id;
}
const roleById = new Map(roles.map((r) => [r.id, r]));
const chById = new Map(channels.map((c) => [c.id, c]));
const memberIds = new Set(members.map((m) => m.user.id));
const origRoleIds = new Set(O.roles.map((r) => r.id));
const origChIds = new Set(O.channels.map((c) => c.id));
const idMap = new Map(); // old id -> new id (for things that had to be recreated)
const mapId = (id) => idMap.get(id) || id;

const roleBody = (r) => {
    const c = r.colors || { primary_color: r.color, secondary_color: null, tertiary_color: null };
    return {
        name: r.name,
        permissions: r.permissions,
        hoist: r.hoist,
        mentionable: r.mentionable,
        icon: null,
        unicode_emoji: null,
        colors: {
            primary_color: c.primary_color ?? r.color ?? 0,
            secondary_color: c.secondary_color ?? null,
            tertiary_color: c.tertiary_color ?? null,
        },
    };
};

// ---- 1. roles: recreate deleted ones, restore the rest ----
console.log("\n== Roles ==");
for (const r of O.roles) {
    if (r.id === G) {
        // @everyone
        log("RESTORE @everyone permissions");
        await tryDo("@everyone", () => rest.patch(Routes.guildRole(G, G), { body: { permissions: r.permissions } }));
        continue;
    }
    if (r.managed) continue; // bot/integration roles come back when those bots are re-invited
    const cur = roleById.get(r.id);
    if (!cur) {
        log(`RECREATE role "${r.name}"`);
        const made = await tryDo(r.name, () => rest.post(Routes.guildRoles(G), { body: roleBody(r) }));
        if (made) {
            idMap.set(r.id, made.id);
            roles.push(made);
        }
    } else {
        const ch = [];
        if (cur.name !== r.name) ch.push(`name "${cur.name}" → "${r.name}"`);
        if (cur.permissions !== r.permissions) ch.push("permissions");
        if (cur.hoist !== r.hoist) ch.push("hoist");
        if (cur.icon || cur.unicode_emoji) ch.push("remove icon");
        const oc = roleBody(r).colors,
            cc = cur.colors || {};
        if (cc.primary_color !== oc.primary_color || (cc.secondary_color ?? null) !== oc.secondary_color)
            ch.push("colour");
        if (ch.length) {
            log(`RESTORE role "${r.name}": ${ch.join(", ")}`);
            await tryDo(r.name, () => rest.patch(Routes.guildRole(G, r.id), { body: roleBody(r) }));
        }
    }
}

// ---- 2. members: give everyone exactly their old roles back ----
console.log("\n== Members ==");
const origMember = new Map(O.members.map((m) => [m.user.id, m]));
roles = await rest.get(Routes.guildRoles(G));
const managedIds = new Set(roles.filter((r) => r.managed).map((r) => r.id));
let memberChanges = 0;
for (const m of members) {
    if (m.user.bot) continue;
    const om = origMember.get(m.user.id);
    const want = new Set((om ? om.roles : []).filter((id) => origRoleIds.has(id) && !managedIds.has(id)).map(mapId));
    for (const id of m.roles) if (managedIds.has(id)) want.add(id); // e.g. their Server Booster role stays
    const have = new Set(m.roles);
    const same = want.size === have.size && [...want].every((id) => have.has(id));
    if (same) continue;
    memberChanges++;
    const added = [...want].filter((id) => !have.has(id)).length,
        removed = [...have].filter((id) => !want.has(id)).length;
    log(`MEMBER ${m.user.username}${om ? "" : " (joined after the scan)"}: +${added} −${removed} roles`);
    await tryDo(m.user.username, () =>
        rest.patch(Routes.guildMember(G, m.user.id), {
            body: { roles: [...want] },
            reason: "Revert to before Ashvane",
        }),
    );
    if (APPLY) await sleep(150);
}
console.log(`${memberChanges} members to change`);

// ---- 3. channels ----
console.log("\n== Channels ==");
const overwrites = (c) =>
    (c.permission_overwrites || [])
        .map((o) => ({ ...o, id: mapId(o.id) }))
        .filter((o) => (o.type === 0 ? o.id === G || roles.some((r) => r.id === o.id) : memberIds.has(o.id)));
// recreate deleted categories first, then other deleted channels
const missing = O.channels
    .filter((c) => !chById.has(c.id))
    .sort((a, b) => (a.type === 4 ? -1 : 0) - (b.type === 4 ? -1 : 0));
for (const c of missing) {
    if (c.type === 0 && /^(priority-)?skywars-/.test(c.name)) {
        log(`SKIP old TierForge ticket #${c.name} (its messages are saved in data/legacy-tickets)`);
        continue;
    }
    log(`RECREATE ${c.type === 4 ? "category" : c.type === 2 ? "voice" : "channel"} "${c.name}"`);
    const made = await tryDo(c.name, () =>
        rest.post(Routes.guildChannels(G), {
            body: {
                name: c.name,
                type: c.type,
                parent_id: c.parent_id ? mapId(c.parent_id) : null,
                permission_overwrites: overwrites(c),
            },
        }),
    );
    if (made) {
        idMap.set(c.id, made.id);
        channels.push(made);
        chById.set(made.id, made);
    }
}
// restore every original channel that still exists
for (const c of O.channels) {
    const cur = chById.get(c.id);
    if (!cur) continue;
    const body = {
        name: c.name,
        parent_id: c.parent_id ? mapId(c.parent_id) : null,
        permission_overwrites: overwrites(c),
    };
    if (cur.type === 0 || cur.type === 5) {
        body.topic = null;
        body.rate_limit_per_user = 0;
    }
    const ch = [];
    if (cur.name !== c.name) ch.push(`name "${cur.name}" → "${c.name}"`);
    if ((cur.parent_id || null) !== body.parent_id) ch.push("category");
    if (cur.topic) ch.push("clear description");
    if (cur.rate_limit_per_user) ch.push("clear slowmode");
    const norm = (arr) =>
        JSON.stringify((arr || []).map((o) => [o.id, o.type, String(o.allow), String(o.deny)]).sort());
    if (norm(cur.permission_overwrites) !== norm(body.permission_overwrites)) ch.push("permissions");
    if (ch.length) {
        log(`RESTORE "${c.name}": ${ch.join(", ")}`);
        await tryDo(c.name, () => rest.patch(Routes.channel(c.id), { body }));
    }
}
// delete channels that Ashvane created
for (const c of channels) {
    if (origChIds.has(c.id) || [...idMap.values()].includes(c.id)) continue;
    log(`DELETE new ${c.type === 4 ? "category" : c.type === 2 ? "voice channel" : "channel"} "${c.name}"`);
    await tryDo(c.name, () => rest.delete(Routes.channel(c.id), { reason: "Revert to before Ashvane" }));
}

// ---- 4. delete roles Ashvane created ----
console.log("\n== New roles ==");
for (const r of roles) {
    if (origRoleIds.has(r.id) || [...idMap.values()].includes(r.id) || r.managed || r.id === G) continue;
    log(`DELETE new role "${r.name}"`);
    await tryDo(r.name, () => rest.delete(Routes.guildRole(G, r.id), { reason: "Revert to before Ashvane" }));
}

// ---- 5. order ----
console.log("\n== Order ==");
if (APPLY) {
    roles = await rest.get(Routes.guildRoles(G));
    const botRole = roles.find((r) => r.tags?.bot_id === BOT);
    const orig = O.roles
        .filter((r) => r.id !== G && !r.managed)
        .sort((a, b) => b.position - a.position)
        .map((r) => mapId(r.id))
        .filter((id) => roles.some((x) => x.id === id));
    const others = roles.filter((r) => r.id !== G && r.id !== botRole.id && !orig.includes(r.id)).map((r) => r.id); // e.g. Server Booster
    const order = [...orig, ...others];
    const top = botRole.position - 1;
    await tryDo("role order", () =>
        rest.patch(Routes.guildRoles(G), { body: order.map((id, i) => ({ id, position: Math.max(1, top - i) })) }),
    );
    const pos = O.channels
        .filter((c) => chById.has(mapId(c.id)) || idMap.has(c.id))
        .map((c) => ({ id: mapId(c.id), position: c.position }));
    await tryDo("channel order", () => rest.patch(Routes.guildChannels(G), { body: pos }));
    console.log("roles and channels reordered");
} else console.log("(roles and channels will be put back in their old order)");

// ---- 6. Ashvane's messages, server settings, commands ----
console.log("\n== Clean-up ==");
channels = await rest.get(Routes.guildChannels(G));
let msgs = 0;
for (const c of channels.filter((x) => x.type === 0 || x.type === 5)) {
    const list = await rest
        .get(Routes.channelMessages(c.id), { query: new URLSearchParams({ limit: "100" }) })
        .catch(() => []);
    for (const m of list.filter((x) => x.author.id === BOT)) {
        msgs++;
        await tryDo("message", () => rest.delete(Routes.channelMessage(c.id, m.id)));
    }
}
log(`DELETE ${msgs} messages Ashvane posted`);
const g = O.guild;
log("RESTORE server settings (system channel, rules channel, verification level, content filter)");
await tryDo("guild", () =>
    rest.patch(Routes.guild(G), {
        body: {
            system_channel_id: g.system_channel_id ? mapId(g.system_channel_id) : null,
            rules_channel_id: g.rules_channel_id ? mapId(g.rules_channel_id) : null,
            verification_level: g.verification_level,
            explicit_content_filter: g.explicit_content_filter,
            system_channel_flags: g.system_channel_flags,
        },
    }),
);
log("REMOVE Ashvane slash commands");
await tryDo("commands", () => rest.put(Routes.applicationCommands(BOT), { body: [] }));
console.log("\nDone.", APPLY ? "" : "Dry run only: nothing changed.");
