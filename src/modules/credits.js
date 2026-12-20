import { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { COLORS } from '../lib/context.js';
import { BOT_NAME } from '../config/brand.js';

export default {
  name: 'credits',
  commands: [{
    data: new SlashCommandBuilder().setName('credits').setDescription(`Who made ${BOT_NAME}`),
    async run(i, ctx) {
      const id = process.env.CREDITS_USER_ID, name = process.env.CREDITS_NAME || 'Tom';
      const e = ctx.embed(COLORS.purple)
        .setTitle(`✨ ${BOT_NAME}`)
        .setThumbnail(ctx.client.user.displayAvatarURL({ size: 256 }))
        .setDescription(`This bot was created by **${name}** (<@${id}>).\n\nClick the button below to view his Discord profile.`);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(`View ${name}'s profile`).setEmoji('👤').setURL(`https://discord.com/users/${id}`));
      return i.reply({ embeds: [e], components: [row], ephemeral: true });
    },
  }],
};
