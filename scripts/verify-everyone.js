// Makes every member (except the server owner and bots) verify again: removes Member, adds Unverified.
// Nothing else is touched, so staff keep their roles. Then posts the @everyone announcement in #general.
import { REST, Routes } from "discord.js";
import "dotenv/config";
import fs from "node:fs";
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_BOT_TOKEN);
const G = process.env.GUILD_ID;
const C = JSON.parse(fs.readFileSync("data/channels.json", "utf8"));
const APPLY = process.argv.includes("--apply");
const guild = await rest.get(Routes.guild(G));
const roles = await rest.get(Routes.guildRoles(G));
const MEMBER = roles.find((r) => r.name === "Member").id;
const UNV = roles.find((r) => r.name === "Unverified").id;
const owners = new Set([guild.owner_id, process.env.OWNER_USER_ID].filter(Boolean));
const all = [];
for (let after = "0"; ; ) {
    const b = await rest.get(Routes.guildMembers(G), { query: new URLSearchParams({ limit: "1000", after }) });
    all.push(...b);
    if (b.length < 1000) break;
    after = b.at(-1).user.id;
}
const targets = all.filter(
    (m) => !m.user.bot && !owners.has(m.user.id) && (m.roles.includes(MEMBER) || !m.roles.includes(UNV)),
);
console.log(`${targets.length} members to switch (owner and bots skipped)`);
if (!APPLY) process.exit(0);
const reason = "Re-verification rollout (requested by Tom)";
let done = 0;
const failed = [];
for (const m of targets) {
    try {
        if (!m.roles.includes(UNV)) await rest.put(Routes.guildMemberRole(G, m.user.id, UNV), { reason });
        if (m.roles.includes(MEMBER)) await rest.delete(Routes.guildMemberRole(G, m.user.id, MEMBER), { reason });
        done++;
    } catch (e) {
        failed.push(`${m.user.username}: ${e.status} ${e.message}`);
    }
    if (done % 25 === 0) console.log(`  ${done}/${targets.length}`);
}
console.log(`Switched ${done}/${targets.length}.${failed.length ? `\nFailed:\n${failed.join("\n")}` : ""}`);
const verify = C.verify ? `<#${C.verify}>` : "#verify";
await rest.post(Routes.channelMessages(C.general), {
    body: {
        content: "@everyone please verify again!",
        embeds: [
            {
                color: 0x22e4ff,
                title: "🔐 New verification",
                description: `We've upgraded our security. Head to ${verify} and press **Verify** to get access back. It takes 10 seconds!\n\n-# Turn off any VPN first. Stuck? Ask a staff member.`,
                footer: {
                    text: `${process.env.BOT_NAME || "Ashvane"} • ${process.env.COMMUNITY_NAME || "Capitano's Network"}`,
                },
                timestamp: new Date().toISOString(),
            },
        ],
        allowed_mentions: { parse: ["everyone"] },
    },
});
console.log("Announcement posted in #general.");
