// Ashvane staff dashboard (no frameworks). All text goes in through textContent, never innerHTML.
'use strict';
const CSRF = document.querySelector('meta[name=csrf]').content;
const $app = document.getElementById('app');
let ME = null;

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
async function api(path, opts = {}) {
  const r = await fetch(`/dashboard/api${path}`, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', 'X-CSRF': CSRF }, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  if (r.status === 401) { location.href = '/dashboard'; throw new Error('logged out'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
function toast(text, bad = false) { const t = h('div', { class: `toast${bad ? ' bad' : ''}` }, text); document.body.append(t); setTimeout(() => t.remove(), 3800); }
const fail = (e) => toast(e.message, true);
const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`; return new Date(d).toLocaleDateString(); };
const dur = (ms) => { const s = Math.floor(ms / 1000); const d = Math.floor(s / 86400); const hh = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); return d ? `${d}d ${hh}h` : hh ? `${hh}h ${m}m` : `${m}m`; };
const mb = (b) => `${Math.round(b / 1048576)} MB`;
const roleChip = (r) => h('span', { class: 'role' }, h('i', { style: `background:${r.color === '#000000' ? '#99aab5' : r.color}` }), r.name);
const avatar = (src, cls = '') => h('img', { class: `av ${cls}`, src: src || '/static/logo.png', alt: '', loading: 'lazy' });
const head = (title, sub, ...right) => h('div', { class: 'head' }, h('div', null, h('h1', null, title), sub && h('p', null, sub)), h('div', { class: 'row' }, right));

// ---------- pages ----------
const PAGES = [
  { id: 'overview', icon: '📊', label: 'Overview', render: overview },
  { id: 'staff', icon: '🛡️', label: 'Staff', render: staff },
  { id: 'post', icon: '📢', label: 'Post as bot', render: post, admin: true },
  { id: 'dms', icon: '✉️', label: 'Bot DMs', render: dms, admin: true },
  { id: 'notes', icon: '📝', label: 'Notes', render: notes },
  { id: 'guide', icon: '📖', label: 'Role guidebook', render: guide },
];

async function overview(root) {
  const s = await api('/status');
  const st = s.stats;
  const stat = (n, l, grad) => h('div', { class: 'card stat' }, h('div', { class: `n${grad ? ' grad' : ''}` }, n), h('div', { class: 'l' }, l));
  const svc = (name, ok, detail) => h('div', { class: 'item' }, h('span', { class: `dot ${ok ? 'on' : 'off'}` }), h('div', { class: 'grow' }, h('b', null, name)), h('span', { class: 'muted' }, detail));
  root.append(
    head('Overview', `${s.server.name} · everything at a glance`, h('button', { class: 'btn ghost sm', onclick: () => go('overview') }, '↻ Refresh')),
    h('div', { class: 'grid g4' },
      stat(s.server.members.toLocaleString(), 'Members', true), stat(st.openTickets, 'Open tickets'), stat(st.pendingApps, 'Pending applications'), stat(st.unreadDms, 'Unread DMs'),
      stat(st.verifiedToday, 'Verified today'), stat(st.tierTestsWeek, 'Tier tests this week'), stat(st.giveaways, 'Running giveaways'), stat(st.count, 'Counting', true)),
    h('div', { class: 'grid g2', style: 'margin-top:14px' },
      h('div', { class: 'card' }, h('h2', null, 'Bot'),
        h('div', { class: 'row', style: 'margin-bottom:12px' }, avatar(s.bot.avatar, 'l'), h('div', null, h('b', null, s.bot.tag), h('div', { class: 'muted' }, h('span', { class: 'dot on' }), ' Online'))),
        h('dl', { class: 'kv' }, h('dt', null, 'Uptime'), h('dd', null, dur(s.bot.uptime)), h('dt', null, 'Discord ping'), h('dd', null, `${s.bot.ping} ms`),
          h('dt', null, 'Memory'), h('dd', null, mb(s.bot.memory)), h('dt', null, 'Slash commands'), h('dd', null, s.bot.commands ?? '-'),
          h('dt', null, 'Modules'), h('dd', null, s.bot.modules.length), h('dt', null, 'Node'), h('dd', null, s.bot.node))),
      h('div', { class: 'card' }, h('h2', null, 'Services'),
        h('div', { class: 'list' },
          svc('Discord gateway', s.bot.ping >= 0, `${s.bot.ping} ms`),
          svc('Database', s.services.database.ok, `${s.services.database.ms} ms`),
          svc('Music (Lavalink)', s.services.music.ok, s.services.music.playing.length ? `playing in ${s.services.music.playing.length} channel(s)` : s.services.music.ok ? 'idle' : 'offline'),
          svc('Website', true, 'this page')),
        h('h2', { style: 'margin-top:18px' }, 'VPS'),
        h('dl', { class: 'kv' }, h('dt', null, 'Load'), h('dd', null, s.vps.load.toFixed(2)), h('dt', null, 'RAM'), h('dd', null, `${mb(s.vps.memUsed)} / ${mb(s.vps.memTotal)}`)),
        h('div', { class: 'bar', style: 'margin-top:8px' }, h('i', { style: `width:${Math.round((s.vps.memUsed / s.vps.memTotal) * 100)}%` }))),
      h('div', { class: 'card' }, h('h2', null, 'Server'),
        h('dl', { class: 'kv' }, h('dt', null, 'Boosts'), h('dd', null, `${s.server.boosts} (level ${s.server.tier})`), h('dt', null, 'Roles'), h('dd', null, `${s.server.roles} / 250`),
          h('dt', null, 'Channels'), h('dd', null, `${s.server.channels} / 500`), h('dt', null, 'Emojis'), h('dd', null, s.server.emojis), h('dt', null, 'Tickets this week'), h('dd', null, st.ticketsWeek))),
      h('div', { class: 'card' }, h('h2', null, 'Modules'), h('div', { class: 'chips' }, s.bot.modules.map((m) => h('span', { class: 'pill' }, h('span', { class: 'dot on' }), m))))),
  );
}

async function staff(root) {
  const d = await api('/staff');
  root.append(head('Staff', `${d.total} staff members`));
  if (ME.admin && d.grantable.length) {
    const results = h('div', { class: 'list' });
    const roleSel = h('select', null, d.grantable.map((r) => h('option', { value: r.id }, r.name)));
    const reason = h('input', { placeholder: 'Reason (optional, shown in staff changelogs)', maxlength: 300 });
    let timer;
    const search = h('input', { placeholder: 'Search a member by name or paste their ID…', oninput: () => { clearTimeout(timer); timer = setTimeout(find, 300); } });
    async function find() {
      results.replaceChildren();
      if (!search.value.trim()) return;
      const found = await api(`/members/search?q=${encodeURIComponent(search.value.trim())}`).catch(fail);
      if (!found?.length) return results.append(h('div', { class: 'empty' }, 'Nobody found.'));
      for (const m of found.filter((x) => !x.bot)) {
        const act = (action) => async (e) => {
          e.target.disabled = true;
          try { const r = await api('/staff/role', { method: 'POST', body: { userId: m.id, roleId: roleSel.value, action, reason: reason.value } }); toast(r.note || `${action === 'add' ? 'Added' : 'Removed'} ✓`); go('staff'); } catch (x) { fail(x); e.target.disabled = false; }
        };
        results.append(h('div', { class: 'item' }, avatar(m.avatar), h('div', { class: 'grow' }, h('b', null, m.name), h('div', { class: 'sub' }, `@${m.username} · ${m.roles.slice(0, 4).map((r) => r.name).join(', ') || 'no roles'}`)),
          h('button', { class: 'btn sm', onclick: act('add') }, 'Give role'), h('button', { class: 'btn ghost sm', onclick: act('remove') }, 'Remove')));
      }
    }
    root.append(h('div', { class: 'card', style: 'margin-bottom:18px' }, h('h2', null, 'Add or remove staff'),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr 240px;gap:10px' }, search, roleSel), h('div', { style: 'margin-top:10px' }, reason), results,
      h('small', null, 'You can only manage roles below your own. Roles with Administrator can only be given by the owners. New staff get a welcome post in the staff roster and every change is logged.')));
  }
  const box = h('div', { class: 'card' });
  for (const g of d.groups) {
    box.append(h('div', { class: 'group' }, h('div', { class: 'group-h' }, g.icon && h('img', { src: g.icon, alt: '' }), h('b', { style: `color:${g.color === '#000000' ? 'inherit' : g.color}` }, g.name), h('span', { class: 'pill' }, g.members.length)),
      g.members.length ? h('div', { class: 'chips' }, g.members.map((m) => h('span', { class: 'chip', title: `@${m.username}` }, h('img', { src: m.avatar, alt: '' }), m.name))) : h('div', { class: 'dim' }, 'Nobody yet')));
  }
  root.append(box);
}

async function post(root) {
  const [channels, roles] = await Promise.all([api('/channels'), api('/roles')]);
  const ch = h('select', null, h('option', { value: '' }, 'Choose a channel…'), Object.entries(channels.reduce((a, c) => ((a[c.category || 'No category'] ??= []).push(c), a), {}))
    .map(([cat, list]) => h('optgroup', { label: cat }, list.map((c) => h('option', { value: c.id }, `#${c.name}`)))));
  const content = h('textarea', { placeholder: 'Message text (optional if you use an embed). Markdown works.', maxlength: 2000, oninput: render });
  const useEmbed = h('input', { type: 'checkbox', onchange: render });
  const title = h('input', { placeholder: 'Embed title', maxlength: 256, oninput: render });
  const desc = h('textarea', { placeholder: 'Embed text', maxlength: 4000, oninput: render });
  const color = h('input', { type: 'color', value: '#22e4ff', oninput: render, style: 'height:42px;padding:4px' });
  const image = h('input', { placeholder: 'Image URL (https://…)', oninput: render });
  const pingSel = h('select', { multiple: true, size: 5 }, roles.filter((r) => r.mentionable).map((r) => h('option', { value: r.id }, `@${r.name}`)));
  const everyone = h('input', { type: 'checkbox' });
  const embedBox = h('div', { style: 'display:none' }, h('div', { class: 'field' }, h('label', null, 'Title'), title), h('div', { class: 'field' }, h('label', null, 'Text'), desc),
    h('div', { class: 'grid', style: 'grid-template-columns:90px 1fr;gap:10px' }, h('div', null, h('label', null, 'Colour'), color), h('div', null, h('label', null, 'Image'), image)));
  const preview = h('div', { class: 'preview' });
  function render() {
    embedBox.style.display = useEmbed.checked ? '' : 'none';
    preview.replaceChildren(...[h('div', { class: 'who' }, h('img', { src: '/static/logo.png', alt: '' }), h('b', null, (window.BOT_NAME||'Ashvane')), h('span', { class: 'app' }, 'APP')),
      content.value && h('div', { style: 'white-space:pre-wrap' }, content.value),
      useEmbed.checked && (title.value || desc.value || image.value) && h('div', { class: 'em', style: `--c:${color.value}` }, title.value && h('b', null, title.value), desc.value && h('div', null, desc.value), /^https:\/\//.test(image.value) && h('img', { src: image.value, alt: '' })),
      !content.value && !(useEmbed.checked && (title.value || desc.value)) && h('div', { class: 'dim' }, 'Your message preview shows here.')].filter(Boolean));
  }
  const send = h('button', { class: 'btn', onclick: async () => {
    if (!ch.value) return toast('Choose a channel first.', true);
    send.disabled = true;
    try {
      const r = await api('/post', { method: 'POST', body: { channelId: ch.value, content: content.value, allowEveryone: everyone.checked, pingRoles: [...pingSel.selectedOptions].map((o) => o.value),
        embed: useEmbed.checked ? { title: title.value, description: desc.value, color: color.value, image: image.value } : null } });
      toast('Posted ✓'); content.value = ''; title.value = ''; desc.value = ''; image.value = ''; render();
      window.open(r.url, '_blank', 'noopener');
    } catch (e) { fail(e); } finally { send.disabled = false; }
  } }, '📢 Post');
  root.append(head('Post as bot', `Send a message as ${window.BOT_NAME||'Ashvane'}. Every post is logged with your name.`),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', null, 'Channel'), ch), h('div', { class: 'field' }, h('label', null, 'Message'), content),
        h('label', { class: 'check field' }, useEmbed, 'Add an embed'), embedBox,
        h('div', { class: 'field' }, h('label', null, 'Ping roles (hold Ctrl to pick several)'), pingSel),
        ME.canGrantAdmin && h('label', { class: 'check field' }, everyone, 'Allow @everyone / @here'), send),
      h('div', { class: 'card' }, h('h2', null, 'Preview'), preview)));
  render();
}

async function dms(root) {
  const list = h('div', { class: 'list scroll' });
  const pane = h('div', { class: 'card' }, h('div', { class: 'empty' }, 'Pick a conversation.'));
  root.append(head('Bot DMs', `Messages people sent to ${window.BOT_NAME||'Ashvane'}. Replies are sent as the bot and logged.`, h('button', { class: 'btn ghost sm', onclick: () => go('dms') }, '↻ Refresh')),
    h('div', { class: 'dms' }, h('div', { class: 'card' }, h('h2', null, 'Conversations'), list), pane));
  const convos = await api('/dms');
  if (!convos.length) list.append(h('div', { class: 'empty' }, 'No DMs yet.'));
  let current = null;
  for (const c of convos) {
    const el = h('div', { class: 'item clickable', onclick: () => { [...list.children].forEach((x) => x.classList.remove('on')); el.classList.add('on'); open(c.user_id); } },
      avatar(c.avatar), h('div', { class: 'grow' }, h('b', null, c.username || c.user_id), h('div', { class: 'sub' }, `${c.direction === 'out' ? 'You: ' : ''}${c.content || '📎 attachment'}`)),
      h('div', { class: 'col', style: 'align-items:flex-end;gap:2px' }, h('small', null, ago(c.created_at)), Number(c.unread) > 0 && h('span', { class: 'pill hot' }, c.unread)));
    list.append(el);
  }
  async function open(uid) {
    current = uid;
    pane.replaceChildren(h('div', { class: 'empty' }, 'Loading…'));
    const d = await api(`/dms/${uid}`).catch(fail); if (!d || current !== uid) return;
    const msgs = h('div', { class: 'msgs' }, d.messages.map((m) => h('div', { class: `msg ${m.direction}` }, m.content,
      (m.attachments || []).map((a) => (/^image\//.test(a.type || '') ? h('a', { href: a.url, target: '_blank', rel: 'noopener' }, h('img', { src: a.url, alt: a.name })) : h('div', null, h('a', { href: a.url, target: '_blank', rel: 'noopener' }, `📎 ${a.name}`)))),
      h('div', { class: 'meta' }, `${m.direction === 'out' ? `${m.staff || 'Staff'} · ` : ''}${new Date(m.created_at).toLocaleString()}`))));
    const box = h('textarea', { placeholder: `Reply as ${window.BOT_NAME||'Ashvane'}…`, maxlength: 2000, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendBtn.click(); } } });
    const sendBtn = h('button', { class: 'btn', onclick: async () => {
      if (!box.value.trim()) return; sendBtn.disabled = true;
      try { await api(`/dms/${uid}`, { method: 'POST', body: { content: box.value } }); box.value = ''; open(uid); } catch (e) { fail(e); sendBtn.disabled = false; }
    } }, 'Send');
    const u = d.user;
    const scroll = h('div', { class: 'scroll' }, msgs);
    pane.replaceChildren(h('div', { class: 'row', style: 'margin-bottom:12px' }, avatar(u?.avatar), h('div', { class: 'grow' }, h('b', null, u?.name || uid), h('div', { class: 'sub dim' }, `@${u?.username || '?'} · ${u?.inServer ? 'in the server' : 'not in the server'}`))),
      scroll, h('div', { class: 'compose' }, box, sendBtn));
    scroll.scrollTop = scroll.scrollHeight;
  }
}

async function notes(root, sub) {
  const subject = sub && /^\d{17,20}$/.test(sub) ? sub : null;
  const [list, people] = await Promise.all([api(`/notes${subject ? `?user=${subject}` : ''}`), api('/notes/members')]);
  const who = subject ? people.find((p) => p.id === subject) : null;
  const text = h('textarea', { placeholder: subject ? 'Write a note about this member…' : 'Write a note for the staff team…', maxlength: 4000 });
  const add = h('button', { class: 'btn', onclick: async () => {
    if (!text.value.trim()) return; add.disabled = true;
    try { await api('/notes', { method: 'POST', body: { body: text.value, subjectId: subject } }); toast('Note saved ✓'); go('notes', subject); } catch (e) { fail(e); add.disabled = false; }
  } }, 'Add note');
  const feed = h('div', { class: 'col' });
  if (!list.length) feed.append(h('div', { class: 'empty' }, 'No notes yet.'));
  for (const n of list) {
    feed.append(h('div', { class: `note${n.pinned ? ' pinned' : ''}` },
      h('div', { class: 'row between' }, h('div', { class: 'row' }, avatar(n.author?.avatar, 's'), h('b', null, n.author?.name || 'Unknown'), h('small', null, ago(n.created_at)), n.pinned && h('span', { class: 'pill hot' }, '📌 Pinned')),
        h('div', { class: 'actions' }, h('button', { class: 'btn ghost sm', onclick: () => api(`/notes/${n.id}/pin`, { method: 'POST' }).then(() => go('notes', subject), fail) }, n.pinned ? 'Unpin' : 'Pin'),
          (n.mine || ME.admin) && h('button', { class: 'btn ghost sm', onclick: () => confirm('Delete this note?') && api(`/notes/${n.id}`, { method: 'DELETE' }).then(() => go('notes', subject), fail) }, 'Delete'))),
      h('div', { class: 'body' }, n.body)));
  }
  // member picker
  const results = h('div', { class: 'list' });
  let timer;
  const search = h('input', { placeholder: 'Find a member to write about…', oninput: () => { clearTimeout(timer); timer = setTimeout(async () => {
    results.replaceChildren(); if (!search.value.trim()) return;
    const found = await api(`/members/search?q=${encodeURIComponent(search.value.trim())}`).catch(fail);
    (found || []).forEach((m) => results.append(h('div', { class: 'item clickable', onclick: () => go('notes', m.id) }, avatar(m.avatar, 's'), h('div', { class: 'grow' }, h('b', null, m.name), h('div', { class: 'sub' }, `@${m.username}`)))));
  }, 300); } });
  root.append(head(who ? `Notes on ${who.name}` : subject ? 'Notes on member' : 'Notes', subject ? 'Private to staff. The member never sees these.' : 'Shared notes for the staff team. Pin the important ones.',
    subject && h('button', { class: 'btn ghost sm', onclick: () => go('notes') }, '← Team notes')),
  h('div', { class: 'grid', style: 'grid-template-columns:minmax(0,1fr) 300px;gap:14px' },
    h('div', { class: 'col' }, h('div', { class: 'card' }, text, h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:10px' }, add)), feed),
    h('div', { class: 'col' }, h('div', { class: 'card' }, h('h2', null, 'Member notes'), search, results,
      h('div', { class: 'list', style: 'margin-top:8px' }, !subject ? null : h('div', { class: 'item clickable', onclick: () => go('notes') }, h('span', null, '📝'), h('div', { class: 'grow' }, h('b', null, 'Team notes'))),
        people.map((p) => h('div', { class: `item clickable${p.id === subject ? ' on' : ''}`, onclick: () => go('notes', p.id) }, avatar(p.avatar, 's'), h('div', { class: 'grow' }, h('b', null, p.name), h('div', { class: 'sub' }, `${p.n} note${p.n === 1 ? '' : 's'} · ${ago(p.last)}${p.inServer ? '' : ' · left'}`)))))))));
}

async function guide(root) {
  const roles = await api('/guidebook');
  const filter = h('input', { placeholder: 'Search roles…', style: 'max-width:280px', oninput: () => draw() });
  const grid = h('div', { class: 'guide' });
  function draw() {
    const f = filter.value.toLowerCase();
    grid.replaceChildren(...roles.filter((r) => !f || r.name.toLowerCase().includes(f) || r.description.toLowerCase().includes(f)).map((r) => {
      const p = h('p', null, r.description || h('span', { class: 'dim' }, 'No description yet.'));
      const card = h('div', { class: 'grole', style: `--c:${r.color === '#000000' ? '#4b4d63' : r.color}` },
        h('div', { class: 'top' }, r.icon ? h('img', { src: r.icon, alt: '' }) : r.emoji ? h('span', null, r.emoji) : h('i', { class: 'dot', style: `background:${r.color === '#000000' ? '#99aab5' : r.color}` }),
          h('b', null, r.name), r.admin && h('span', { class: 'pill', title: 'Has Administrator' }, '⚠️ Admin'), h('span', { class: 'pill', title: 'Members' }, `👥 ${r.members}`)), p);
      if (ME.admin && !r.managed) {
        card.append(h('button', { class: 'btn ghost sm', style: 'margin-top:8px', onclick: (e) => {
          const ta = h('textarea', { maxlength: 500, value: r.description });
          const save = h('button', { class: 'btn sm', style: 'margin-top:6px', onclick: async () => {
            try { await api(`/guidebook/${r.id}`, { method: 'POST', body: { description: ta.value } }); r.description = ta.value; toast('Saved ✓'); draw(); } catch (x) { fail(x); }
          } }, 'Save');
          e.target.replaceWith(h('div', null, ta, save)); p.remove(); ta.focus();
        } }, 'Edit'));
      }
      return card;
    }));
  }
  root.append(head('Role guidebook', 'What every role is for. New staff: start here.', filter), grid);
  draw();
}

// ---------- shell ----------
function go(page, sub) { const want = `#${sub ? `${page}/${sub}` : page}`; if (location.hash === want) route(); else location.hash = want; }
let routing = 0;
async function route() {
  const [id, sub] = (location.hash.slice(1) || 'overview').split('/');
  const pg = PAGES.find((p) => p.id === id && (!p.admin || ME.admin)) || PAGES[0];
  document.querySelectorAll('.nav[data-id]').forEach((n) => n.classList.toggle('on', n.dataset.id === pg.id));
  const main = document.querySelector('main.content');
  const ticket = ++routing;
  main.replaceChildren(h('div', { class: 'empty' }, 'Loading…'));
  const root = h('div');
  try { await pg.render(root, sub); if (ticket === routing) main.replaceChildren(root); } catch (e) { if (ticket === routing) main.replaceChildren(h('div', { class: 'empty err' }, e.message)); }
  document.title = `${pg.label} · Staff Dashboard`;
}
(async function start() {
  ME = await api('/me');
  const nav = PAGES.filter((p) => !p.admin || ME.admin).map((p) => h('a', { class: 'nav', 'data-id': p.id, href: `#${p.id}` }, h('span', { class: 'ico' }, p.icon), h('span', { class: 'txt' }, p.label)));
  const top = ME.roles[0];
  $app.replaceChildren(h('div', { class: 'layout' },
    h('aside', { class: 'side' }, h('div', { class: 'brand' }, h('img', { src: '/static/logo.png', alt: '' }), h('div', null, h('b', null, (window.COMMUNITY_NAME||"Capitano's Network")), h('span', null, 'Staff Dashboard'))), nav,
      h('div', { class: 'foot' }, avatar(ME.avatar), h('div', null, h('b', null, ME.name), top && h('small', { style: `color:${top.color === '#000000' ? 'inherit' : top.color}` }, top.name)), h('a', { href: '/dashboard/logout', title: 'Log out' }, 'Log out'))),
    h('main', { class: 'content' })));
  window.addEventListener('hashchange', route);
  route();
})().catch((e) => { $app.replaceChildren(h('div', { class: 'empty err' }, e.message)); });
