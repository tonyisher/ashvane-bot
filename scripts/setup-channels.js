// Channel takeover for the configured server.
//   node scripts/setup-channels.js           -> dry run
//   node scripts/setup-channels.js --apply   -> apply
// Capitano now manages the layout himself: these scripts would overwrite his changes.
if (!process.argv.includes("--overwrite-capitanos-changes")) {
    console.log("Blocked: this script would undo Capitano's own changes to the server.");
    process.exit(1);
}
import { ChannelType, PermissionFlagsBits as F, REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { ARCHIVE_AND_DELETE, DELETE_CHANNELS, END, LAYOUT, MID, TOP } from "../src/config/channels.js";

const APPLY = process.argv.includes("--apply");
const G = process.env.GUILD_ID;
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const log = (...a) => console.log(APPLY ? "[APPLY]" : "[DRY]", ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const roles = await rest.get(Routes.guildRoles(G));
const R = (name) => {
    const r = roles.find((x) => x.name === name);
    if (!r) throw new Error(`Role not found: ${name}`);
    return r.id;
};
let channels = await rest.get(Routes.guildChannels(G));
// Channels created by earlier runs: match by saved ID first (names can change, e.g. the rotating honeypot)
const SAVED = fs.existsSync("data/channels.json") ? JSON.parse(fs.readFileSync("data/channels.json", "utf8")) : {};
const chById = new Map(channels.map((c) => [c.id, c]));
const EVERYONE = G;

// ---------- permission building ----------
const SEND = F.SendMessages | F.CreatePublicThreads | F.CreatePrivateThreads | F.SendMessagesInThreads | F.SendPolls;
function ow() {
    const m = new Map();
    return {
        allow(id, bits) {
            const o = m.get(id) || { allow: 0n, deny: 0n };
            o.allow |= bits;
            o.deny &= ~bits;
            m.set(id, o);
            return this;
        },
        deny(id, bits) {
            const o = m.get(id) || { allow: 0n, deny: 0n };
            o.deny |= bits;
            o.allow &= ~bits;
            m.set(id, o);
            return this;
        },
        list() {
            return [...m].map(([id, o]) => ({ id, type: 0, allow: o.allow.toString(), deny: o.deny.toString() }));
        },
    };
}
const STAFF_ROLES = ["Manager", "Developer", "Admin", "Moderator", "Helper"];
const POSTERS = ["Manager", "Developer", "Admin"];

function categoryPerms(access) {
    const o = ow();
    o.deny(R("Quarantined"), F.ViewChannel | F.Connect);
    o.allow(R("Bots"), F.ViewChannel | F.Connect);
    switch (access) {
        case "start":
            o.allow(EVERYONE, F.ViewChannel | F.ReadMessageHistory).deny(EVERYONE, SEND);
            break;
        // @everyone stays visible (Discord Onboarding needs it); Unverified is what gets blocked
        case "members":
            o.allow(EVERYONE, F.ViewChannel | F.Connect)
                .allow(R("Member"), F.ViewChannel | F.Connect | F.ReadMessageHistory)
                .deny(R("Unverified"), F.ViewChannel | F.Connect);
            break;
        case "boosters":
            o.deny(EVERYONE, F.ViewChannel);
            for (const n of ["Server Booster", "VIP", "Staff"]) o.allow(R(n), F.ViewChannel);
            break;
        case "staff":
            o.deny(EVERYONE, F.ViewChannel | F.Connect);
            for (const n of ["Staff", "Tier Tester"]) o.allow(R(n), F.ViewChannel | F.Connect);
            break;
        case "logs":
            o.deny(EVERYONE, F.ViewChannel);
            for (const n of ["Moderator", "Admin", "Developer", "Manager"])
                o.allow(R(n), F.ViewChannel | F.ReadMessageHistory).deny(R(n), SEND);
            break;
        case "tickets":
            o.deny(EVERYONE, F.ViewChannel);
            break;
    }
    return o;
}
function channelPerms(access, mode) {
    const o = categoryPerms(access);
    const lockSend = () => {
        o.deny(EVERYONE, SEND);
        if (access === "members") o.deny(R("Member"), SEND);
    };
    switch (mode) {
        case "readonly":
        case "panel":
            lockSend();
            break;
        case "staffpost":
            lockSend();
            for (const n of POSTERS) o.allow(R(n), SEND);
            break;
        case "verify":
            o.deny(EVERYONE, F.ViewChannel | SEND)
                .allow(R("Unverified"), F.ViewChannel | F.ReadMessageHistory)
                .deny(R("Member"), F.ViewChannel);
            break;
        case "honeypot":
            o.allow(EVERYONE, F.ViewChannel | F.SendMessages).allow(R("Member"), F.ViewChannel | F.SendMessages);
            break;
        case "level15":
            lockSend();
            o.allow(R("Level 15"), F.SendMessages);
            for (const n of STAFF_ROLES) o.allow(R(n), F.SendMessages);
            break;
        case "thumbmaker":
            lockSend();
            o.allow(R("Thumbnail Maker"), F.SendMessages | F.AttachFiles | F.EmbedLinks);
            break;
        case "vip": {
            const v = ow();
            v.deny(EVERYONE, F.ViewChannel).deny(R("Quarantined"), F.ViewChannel);
            for (const n of ["VIP", "Staff", "Bots"]) v.allow(R(n), F.ViewChannel);
            return v;
        }
    }
    return o;
}

const textName = (prefix, emoji, name) => `${prefix}${emoji}・${name}`;
const voiceName = (prefix, emoji, name) => `${prefix}${emoji}・${name}`;
const sameOverwrites = (a = [], b = []) => {
    const k = (l) =>
        l
            .map((o) => `${o.id}:${o.allow}:${o.deny}`)
            .sort()
            .join("|");
    return (
        k(a.filter((o) => o.allow !== "0" || o.deny !== "0")) === k(b.filter((o) => o.allow !== "0" || o.deny !== "0"))
    );
};

// ---------- 1. give Member to humans who lack it (so the new lock doesn't hide channels from them) ----------
{
    const members = [];
    for (let after = "0"; ; ) {
        const p = await rest.get(Routes.guildMembers(G), { query: new URLSearchParams({ limit: "1000", after }) });
        members.push(...p);
        if (p.length < 1000) break;
        after = p.at(-1).user.id;
    }
    const missing = members.filter((m) => !m.user.bot && !m.roles.includes(R("Member")));
    const bots = members.filter((m) => m.user.bot && !m.roles.includes(R("Bots")));
    log(`MEMBER  add Member role to ${missing.length} members without it; Bots role to ${bots.length} bots`);
    if (APPLY) {
        for (const m of missing) {
            await rest.put(Routes.guildMemberRole(G, m.user.id, R("Member")), {
                reason: "Channel takeover: keep access",
            });
            await sleep(300);
        }
        for (const m of bots) await rest.put(Routes.guildMemberRole(G, m.user.id, R("Bots")));
    }
}

// ---------- 2. archive + delete old TierForge tickets ----------
for (const id of ARCHIVE_AND_DELETE) {
    const c = chById.get(id);
    if (!c) continue;
    log(`ARCHIVE #${c.name} → data/legacy-tickets, then delete`);
    if (APPLY) {
        const msgs = [];
        for (let before; ; ) {
            const q = new URLSearchParams({ limit: "100" });
            if (before) q.set("before", before);
            const page = await rest.get(Routes.channelMessages(id), { query: q });
            msgs.push(...page);
            if (page.length < 100) break;
            before = page.at(-1).id;
        }
        fs.mkdirSync("data/legacy-tickets", { recursive: true });
        fs.writeFileSync(
            path.join("data/legacy-tickets", `${c.name}.json`),
            JSON.stringify({ channel: c, messages: msgs.reverse() }, null, 2),
        );
        await rest.delete(Routes.channel(id), { reason: "Old TierForge ticket closed (archived)" });
    }
}

// ---------- 3. categories + channels ----------
const positions = [];
let catPos = 0;
const created = {};
for (const section of LAYOUT) {
    let cat = section.id ? chById.get(section.id) : channels.find((c) => c.type === 4 && c.name === section.cat);
    const cperms = categoryPerms(section.access).list();
    if (!cat) {
        log(`CREATE  category ${section.cat}`);
        if (APPLY) {
            cat = await rest.post(Routes.guildChannels(G), {
                body: { name: section.cat, type: ChannelType.GuildCategory, permission_overwrites: cperms },
            });
        }
    } else {
        const d = [];
        if (cat.name !== section.cat) d.push(`name "${cat.name}" → "${section.cat}"`);
        if (!sameOverwrites(cat.permission_overwrites, cperms)) d.push("permissions");
        if (d.length) {
            log(`UPDATE  category ${cat.name}: ${d.join(", ")}`);
            if (APPLY)
                await rest.patch(Routes.channel(cat.id), {
                    body: { name: section.cat, permission_overwrites: cperms },
                });
        }
    }
    if (cat) positions.push({ id: cat.id, position: catPos });
    catPos++;

    section.channels.forEach((spec) => {
        spec._i = section.channels.indexOf(spec);
    });
    let i = 0;
    for (const spec of section.channels) {
        const n = section.channels.length;
        const prefix = n === 1 ? TOP : i === 0 ? TOP : i === n - 1 ? END : MID;
        const type = spec.type ?? 0;
        const name = type === 2 ? voiceName(prefix, spec.emoji, spec.name) : textName(prefix, spec.emoji, spec.name);
        const perms = channelPerms(section.access, spec.mode).list();
        const knownId = spec.id || SAVED[spec.key];
        let ch = knownId ? chById.get(knownId) : channels.find((c) => c.name === name);
        const body = { name, permission_overwrites: perms, parent_id: cat?.id };
        if (spec.mode === "honeypot" && ch) body.name = ch.name; // the bot rotates this name; don't fight it
        if (type === 0) {
            body.topic = spec.topic || null;
            body.rate_limit_per_user = spec.slow ?? 0;
        }
        if (ch?.type === 15) {
            delete body.rate_limit_per_user;
            body.topic = spec.topic;
        } // forum
        if (!ch) {
            log(`CREATE  ${name}${type === 2 ? " (voice)" : ""}`);
            if (APPLY && cat) {
                ch = await rest.post(Routes.guildChannels(G), { body: { ...body, type } });
            }
        } else {
            const d = [];
            if (ch.name !== body.name) d.push(`name "${ch.name}" → "${body.name}"`);
            if (cat && ch.parent_id !== cat.id) d.push("move");
            if (type === 0 && (ch.topic || null) !== (body.topic || null)) d.push("topic");
            if (type === 0 && ch.type === 0 && (ch.rate_limit_per_user || 0) !== body.rate_limit_per_user)
                d.push(`slowmode ${body.rate_limit_per_user}s`);
            if (!sameOverwrites(ch.permission_overwrites, perms)) d.push("permissions");
            if (d.length) {
                log(`UPDATE  ${ch.name}: ${d.join(", ")}`);
                if (APPLY) await rest.patch(Routes.channel(ch.id), { body });
            }
        }
        if (ch) {
            positions.push({ id: ch.id, position: i, parent_id: cat?.id });
            created[spec.key] = ch.id;
        }
        i++;
    }
}

// ---------- 4. delete leftovers ----------
for (const [id, why] of Object.entries(DELETE_CHANNELS)) {
    if (!chById.has(id)) continue;
    log(`DELETE  ${chById.get(id).name} (${why})`);
    if (APPLY) await rest.delete(Routes.channel(id), { reason: "Channel takeover" });
}

// ---------- 5. order + save IDs ----------
if (APPLY) {
    // parents are already set by the per-channel PATCH above; bulk call only reorders
    await rest.patch(Routes.guildChannels(G), { body: positions.map(({ id, position }) => ({ id, position })) });
    fs.mkdirSync("data", { recursive: true });
    fs.writeFileSync("data/channels.json", JSON.stringify(created, null, 2));
    // server settings: rules + welcome channels
    await rest.patch(Routes.guild(G), {
        body: { rules_channel_id: created.rules, system_channel_id: created.welcome },
    });
}
log(`ORDER   ${LAYOUT.length} categories`);
console.log(APPLY ? "\nDone. Channel IDs saved to data/channels.json" : "\nDry run only. Nothing was changed.");
