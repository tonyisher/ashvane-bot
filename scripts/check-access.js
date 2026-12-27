// Prints whether the bot can see the guild, its top role position, and current role count.
import { REST, Routes } from "discord.js";
import "dotenv/config";

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const me = await rest.get(Routes.user("@me"));
console.log("Bot:", me.username, me.id);
try {
    const guild = await rest.get(Routes.guild(process.env.GUILD_ID), {
        query: new URLSearchParams({ with_counts: "true" }),
    });
    console.log(
        "Guild:",
        guild.name,
        "| boost tier",
        guild.premium_tier,
        "| boosts",
        guild.premium_subscription_count,
        "| members",
        guild.approximate_member_count,
    );
    const roles = guild.roles.sort((a, b) => b.position - a.position);
    const member = await rest.get(Routes.guildMember(process.env.GUILD_ID, me.id));
    const top = Math.max(...member.roles.map((r) => roles.find((x) => x.id === r)?.position ?? 0));
    console.log(
        "Bot roles:",
        member.roles.map((r) => roles.find((x) => x.id === r)?.name).join(", "),
        "| top position",
        top,
        "of",
        roles.length - 1,
    );
    console.log("Features:", guild.features.join(", "));
} catch (e) {
    console.log("Guild not accessible:", e.status, e.message);
}
