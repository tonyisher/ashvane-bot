import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, MessageFlags } from "discord.js";
import { BOT_NAME } from "../config/brand.js";
import { COLORS } from "../lib/context.js";

export default {
    name: "credits",
    commands: [
        {
            data: new SlashCommandBuilder().setName("credits").setDescription(`Who made ${BOT_NAME}`),
            async run(i, ctx) {
                if (!process.env.CREDITS_NAME) return i.reply("Looks like there's nothing here..");
                const id = process.env.CREDITS_USER_ID,
                    name = process.env.CREDITS_NAME;
                const e = ctx
                    .embed(COLORS.purple)
                    .setTitle(`✨ ${BOT_NAME}`)
                    .setThumbnail(ctx.client.user.displayAvatarURL({ size: 256 }))
                    .setDescription(
                        `This bot was created by **${name}** (<@${id}>).\n\nClick the button below to view their Discord profile.`,
                    );
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setStyle(ButtonStyle.Link)
                        .setLabel(`View ${name}'s profile`)
                        .setEmoji("👤")
                        .setURL(`https://discord.com/users/${id}`),
                );
                return i.reply({ embeds: [e], components: [row], flags: MessageFlags.Ephemeral });
            },
        },
    ],
};
