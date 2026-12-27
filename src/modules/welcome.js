// Welcome cards in #welcome: the member's avatar on top of their Discord banner, plus a cycling greeting.
import { AttachmentBuilder } from "discord.js";
import { COMMUNITY_NAME } from "../config/brand.js";
import { GREETINGS } from "../config/greetings.js";
import { BRAND, brandGradient, circleImage, cover, createCanvas, fitText, img, rr } from "../lib/canvas.js";
import { COLORS } from "../lib/context.js";
import { getSetting, setSetting } from "../lib/db.js";
import { log } from "../lib/logger.js";

async function nextGreeting() {
    // walk through all 500 in a shuffled order before any repeats
    let s = await getSetting("welcome:order");
    if (!s || s.i >= s.order.length) {
        const order = [...GREETINGS.keys()];
        for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
        }
        s = { order, i: 0 };
    }
    const g = GREETINGS[s.order[s.i]] ?? GREETINGS[0];
    await setSetting("welcome:order", { ...s, i: s.i + 1 });
    return g;
}

export async function welcomeCard(member, number) {
    const W = 1100,
        H = 500;
    const cv = createCanvas(W, H);
    const c = cv.getContext("2d");
    c.save();
    rr(c, 0, 0, W, H, 32);
    c.clip();
    const user = await member.user.fetch(true).catch(() => member.user);
    const banner = user.bannerURL?.({ extension: "png", size: 1024 })
        ? await img(user.bannerURL({ extension: "png", size: 1024 }))
        : null;
    if (banner) cover(c, banner, 0, 0, W, H);
    else {
        c.fillStyle = BRAND.bg;
        c.fillRect(0, 0, W, H);
        const g1 = c.createRadialGradient(150, 80, 10, 150, 80, 600);
        g1.addColorStop(0, "rgba(34,228,255,.45)");
        g1.addColorStop(1, "rgba(34,228,255,0)");
        const g2 = c.createRadialGradient(W - 100, H, 10, W - 100, H, 650);
        g2.addColorStop(0, "rgba(176,38,255,.55)");
        g2.addColorStop(1, "rgba(176,38,255,0)");
        c.fillStyle = g1;
        c.fillRect(0, 0, W, H);
        c.fillStyle = g2;
        c.fillRect(0, 0, W, H);
    }
    const shade = c.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, "rgba(8,8,16,.35)");
    shade.addColorStop(1, "rgba(8,8,16,.88)");
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);
    c.restore();
    const av = await img(member.displayAvatarURL({ extension: "png", size: 256 }));
    circleImage(c, av, W / 2, 170, 105, [BRAND.cyan, BRAND.purple]);
    c.textAlign = "center";
    c.font = '34px "Lato Black"';
    c.fillStyle = brandGradient(c, W / 2 - 150, 0, W / 2 + 150, 0);
    c.fillText("W E L C O M E", W / 2, 340);
    c.fillStyle = BRAND.text;
    fitText(c, member.displayName, W - 160, 64, "Lato Black");
    c.fillText(member.displayName, W / 2, 410);
    c.font = '26px "Lato Bold"';
    c.fillStyle = BRAND.muted;
    c.fillText(`Member #${number}  ·  ${COMMUNITY_NAME}`, W / 2, 455);
    return new AttachmentBuilder(await cv.encode("png"), { name: "welcome.png" });
}

async function onJoin(member, ctx) {
    if (member.guild.id !== ctx.guild.id || member.user.bot) return;
    const number = member.guild.memberCount;
    const greeting = (await nextGreeting()).replaceAll("{name}", `**${member.displayName}**`);
    const card = await welcomeCard(member, number).catch((e) => {
        log.error("welcome card", e);
        return null;
    });
    await ctx.send("welcome", {
        content: `${member}`,
        embeds: [
            ctx
                .embed(COLORS.brand)
                .setDescription(
                    `${greeting}\n\n✅ Verify in ${ctx.channel("verify") ?? "#verify"} to unlock the server.`,
                )
                .setImage(card ? "attachment://welcome.png" : null),
        ],
        files: card ? [card] : [],
        allowedMentions: { users: [member.id] },
    });
}

export default {
    name: "welcome",
    events: { guildMemberAdd: (m, ctx) => onJoin(m, ctx).catch((e) => log.error("welcome", e)) },
};
