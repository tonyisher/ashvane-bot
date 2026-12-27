// Stores DMs people send to the bot so staff can read and answer them on the dashboard.
import { COLORS } from "../lib/context.js";
import { q } from "../lib/db.js";

export async function migrateDms() {
    await q(`CREATE TABLE IF NOT EXISTS bot_dms (id SERIAL PRIMARY KEY, user_id TEXT NOT NULL, username TEXT, avatar TEXT, direction TEXT NOT NULL,
    content TEXT, attachments JSONB DEFAULT '[]', staff_id TEXT, read BOOLEAN DEFAULT FALSE, created_at TIMESTAMPTZ DEFAULT now())`);
    await q("CREATE INDEX IF NOT EXISTS bot_dms_user ON bot_dms (user_id, created_at)");
}

/** Sends a DM as the bot on behalf of a staff member and records it. */
export async function replyDm(ctx, userId, staff, content) {
    const user = await ctx.client.users.fetch(userId);
    await user.send({ content, allowedMentions: { parse: [] } });
    await q(
        "INSERT INTO bot_dms (user_id, username, avatar, direction, content, staff_id, read) VALUES ($1,$2,$3,'out',$4,$5,TRUE)",
        [userId, user.username, user.displayAvatarURL({ size: 64 }), content, staff.id],
    );
    await ctx.send("log:mod", {
        embeds: [
            ctx
                .embed(COLORS.blue)
                .setDescription(
                    `✉️ ${staff} replied to <@${userId}>'s DM from the dashboard:\n>>> ${content.slice(0, 1500)}`,
                ),
        ],
    });
}

export default {
    name: "dms",
    async init() {
        await migrateDms();
    },
    events: {
        async messageCreate(msg) {
            if (msg.guild || msg.author.bot) return;
            await q(
                "INSERT INTO bot_dms (user_id, username, avatar, direction, content, attachments) VALUES ($1,$2,$3,'in',$4,$5)",
                [
                    msg.author.id,
                    msg.author.username,
                    msg.author.displayAvatarURL({ size: 64 }),
                    msg.content || null,
                    JSON.stringify(
                        [...msg.attachments.values()].map((a) => ({ name: a.name, url: a.url, type: a.contentType })),
                    ),
                ],
            );
        },
    },
};
