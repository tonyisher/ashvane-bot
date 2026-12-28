// Self-roles panel (#self-roles) and staff ticket-alerts panel (#staff-alerts).
import { ActionRowBuilder, StringSelectMenuBuilder, MessageFlags } from "discord.js";
import { COLORS } from "../lib/context.js";
import { ensurePanel } from "../lib/panels.js";

const GROUPS = {
    device: {
        label: "Device",
        placeholder: "📱 What do you play on?",
        max: 4,
        options: [
            ["pc", "PC", "🖥️"],
            ["mobile", "Mobile", "📱"],
            ["otg", "OTG", "🎮"],
            ["controller", "Controller", "🕹️"],
        ],
    },
    region: {
        label: "Region",
        placeholder: "🌍 Where are you from?",
        max: 1,
        options: [
            ["eu", "Europe (EU)", "🇪🇺"],
            ["na", "North America (NA)", "🌎"],
            ["as", "Asia (AS)", "🌏"],
        ],
    },
    pronouns: {
        label: "Pronouns",
        placeholder: "🏷️ Your pronouns",
        max: 3,
        options: [
            ["hehim", "He/Him", "💙"],
            ["sheher", "She/Her", "💗"],
        ],
    },
    pings: {
        label: "Pings",
        placeholder: "🔔 What do you want to be pinged for?",
        max: 7,
        options: [
            ["pgiveaway", "Giveaways", "🎁"],
            ["ppolls", "Polls", "📊"],
            ["p1v1", "1v1 requests", "⚔️"],
            ["p2v2", "2v2 requests", "👥"],
            ["ppack", "New packs", "📁"],
            ["pthumb", "Thumbnails", "🖼️"],
        ],
    },
};
const ALERTS = {
    label: "Alerts",
    placeholder: "🔔 Pick the ticket alerts you want",
    max: 6,
    options: [
        ["alert:support", "General Support tickets", "🛟"],
        ["alert:report", "Player Report tickets", "🚩"],
        ["alert:tiertest", "Tier Test tickets", "⚔️"],
        ["alert:admin", "Admin tickets", "🛡️"],
        ["alert:apps", "Applications", "📝"],
        ["partnermgr", "Partnership tickets", "🤝"],
    ],
};

const menu = (id, g) =>
    new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`sr:${id}`)
            .setPlaceholder(g.placeholder)
            .setMinValues(0)
            .setMaxValues(Math.min(g.max, g.options.length))
            .addOptions(g.options.map(([v, l, e]) => ({ value: v, label: l, emoji: e }))),
    );

function selfRolesPanel(ctx) {
    return {
        embeds: [
            ctx
                .embed(COLORS.brand)
                .setTitle("🎭 Self Roles")
                .setDescription(
                    [
                        "Pick your roles from the menus below. Pick again any time to change them; whatever you leave unticked is removed.",
                        "",
                        "📱 **Device**: PC, Mobile, OTG, Controller",
                        "🌍 **Region**: EU, NA, AS",
                        "🏷️ **Pronouns**",
                        "🔔 **Pings**: choose what you get notified for",
                    ].join("\n"),
                ),
        ],
        components: Object.entries(GROUPS).map(([id, g]) => menu(id, g)),
    };
}
function alertsPanel(ctx) {
    const r = (k) => (ctx.role(k) ? `<@&${ctx.role(k)}>` : k);
    return {
        embeds: [
            ctx
                .embed(COLORS.purple)
                .setTitle("🔔 Staff Ticket Alerts")
                .setDescription(
                    [
                        "Choose which tickets you get pinged for. You can still see every ticket you have access to; this only controls pings.",
                        "",
                        "**Who handles what**",
                        `🛟 **General Support**: Helpers and up · ${r("alert:support")}`,
                        `🚩 **Player Reports**: Moderators and up · ${r("alert:report")}`,
                        `⚔️ **Tier Tests**: Tier Testers (the matching mode's tester) · ${r("alert:tiertest")}`,
                        `🛡️ **Admin Tickets**: Admins and up · ${r("alert:admin")}`,
                        `📝 **Applications**: Admins and up · ${r("alert:apps")}`,
                        `🤝 **Partnerships**: Partnership Managers · ${r("partnermgr")}`,
                    ].join("\n"),
                ),
        ],
        components: [menu("alerts", ALERTS)],
    };
}

async function applyGroup(i, ctx, group) {
    const g = group === "alerts" ? ALERTS : GROUPS[group];
    if (group === "alerts" && !ctx.isStaff(i.member)) return i.reply({ content: "Staff only.", flags: MessageFlags.Ephemeral });
    const all = g.options.map(([k]) => ctx.role(k)).filter(Boolean);
    const want = new Set(i.values.map((k) => ctx.role(k)).filter(Boolean));
    const add = all.filter((id) => want.has(id) && !i.member.roles.cache.has(id));
    const remove = all.filter((id) => !want.has(id) && i.member.roles.cache.has(id));
    if (add.length) await i.member.roles.add(add, `Self roles: ${g.label}`);
    if (remove.length) await i.member.roles.remove(remove, `Self roles: ${g.label}`);
    const fmt = (ids) => ids.map((id) => `<@&${id}>`).join(" ");
    return i.reply({
        flags: MessageFlags.Ephemeral,
        content: [
            `**${g.label} updated.**`,
            add.length ? `➕ ${fmt(add)}` : "",
            remove.length ? `➖ ${fmt(remove)}` : "",
            !add.length && !remove.length ? "No changes." : "",
        ]
            .filter(Boolean)
            .join("\n"),
    });
}

export default {
    name: "roles-panels",
    async init(client, ctx) {
        await ensurePanel(ctx, "selfroles", "selfroles", selfRolesPanel(ctx));
        await ensurePanel(ctx, "staffalerts", "staffalerts", alertsPanel(ctx));
    },
    selects: { sr: (i, ctx, group) => applyGroup(i, ctx, group) },
};
