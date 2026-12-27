// Shared lookups: roles by config key, channels by layout key, permission helpers.
import { EmbedBuilder } from "discord.js";
import fs from "node:fs";
import path from "node:path";
import { FOOTER_TEXT } from "../config/brand.js";
import { ROLES } from "../config/roles.js";
import { log } from "./logger.js";

export const COLORS = {
    brand: 0x22e4ff,
    purple: 0x9b5cff,
    green: 0x22c55e,
    red: 0xef4444,
    orange: 0xf59e0b,
    grey: 0x64748b,
    blue: 0x3b82f6,
};

export const ctx = {
    client: null,
    guild: null,
    roles: {},
    channels: {},
    async load(client) {
        this.client = client;
        this.guild = process.env.GUILD_ID
            ? await client.guilds.fetch(process.env.GUILD_ID).catch((e) => {
                  log.warn(
                      `env GUILD_ID: can't fetch ${process.env.GUILD_ID} (${e.message}); using the first server instead`,
                  );
                  return client.guilds.cache.first();
              })
            : client.guilds.cache.first(); // no GUILD_ID: first server the bot is in (warned at startup)
        if (!this.guild) throw new Error("No server available — set GUILD_ID or invite the bot to a server");
        await this.guild.roles.fetch();
        await this.guild.channels.fetch();
        this.refreshRoles();
        const file = path.resolve("data", "channels.json");
        this.channels = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
        log.info(
            `Context: ${Object.keys(this.roles).length} roles, ${Object.keys(this.channels).length} channels mapped`,
        );
    },
    refreshRoles() {
        // Exact name first; otherwise ignore emojis, spacing and case, so Capitano can decorate role names
        const norm = (s) =>
            s
                .replace(/[^\p{L}\p{N}*/]+/gu, " ")
                .trim()
                .toLowerCase();
        const live = this.guild.roles.cache.filter((r) => !r.managed);
        const byName = new Map(live.map((r) => [r.name, r.id]));
        const byNorm = new Map(live.map((r) => [norm(r.name), r.id]));
        for (const cfg of ROLES) {
            if (cfg.managedBooster) {
                const b = this.guild.roles.premiumSubscriberRole;
                if (b) this.roles[cfg.key] = b.id;
                continue;
            }
            const id = byName.get(cfg.name) ?? byNorm.get(norm(cfg.name));
            if (id) this.roles[cfg.key] = id;
            else delete this.roles[cfg.key];
        }
    },
    role(key) {
        return this.roles[key];
    },
    channel(key) {
        const id = this.channels[key];
        return id ? this.guild.channels.cache.get(id) : null;
    },

    // --- permission helpers ---
    isOwnerUser(id) {
        return id === process.env.OWNER_USER_ID || id === this.guild.ownerId;
    },
    has(member, key) {
        return !!member?.roles?.cache?.has(this.roles[key]);
    },
    /** Fully exempt from automod and security (bot, server owner, * or Bypass). */
    isBypassed(member) {
        if (!member) return false;
        if (member.id === this.client.user.id || this.isOwnerUser(member.id)) return true;
        return this.has(member, "asterisk") || this.has(member, "bypass");
    },
    /** Allowed to grant/create Administrator: owner, Owner, Co-Owner, Manager, *. */
    canGrantAdmin(member) {
        if (!member) return false;
        if (this.isOwnerUser(member.id) || member.id === this.client.user.id) return true;
        return ["asterisk", "owner", "coowner", "manager"].some((k) => this.has(member, k));
    },
    isStaff(member) {
        return (
            this.isBypassed(member) ||
            ["owner", "coowner", "manager", "developer", "admin", "moderator", "helper", "tiertester"].some((k) =>
                this.has(member, k),
            ) ||
            Object.keys(this.roles).some((k) => k.startsWith("tester:") && this.has(member, k))
        );
    },
    staffLevel(member) {
        const order = ["helper", "moderator", "admin", "developer", "manager", "coowner", "owner"];
        if (this.isOwnerUser(member?.id)) return 99;
        let lvl = 0;
        order.forEach((k, i) => {
            if (this.has(member, k)) lvl = i + 1;
        });
        return lvl;
    },

    async send(key, payload) {
        const ch = this.channel(key);
        if (!ch) {
            log.warn(`No channel for ${key}`);
            return null;
        }
        return ch.send(payload).catch((e) => log.error(`send ${key}`, e));
    },
    embed(color = COLORS.brand) {
        return new EmbedBuilder()
            .setColor(color)
            .setTimestamp()
            .setFooter({ text: FOOTER_TEXT, iconURL: this.client.user.displayAvatarURL() });
    },
};
