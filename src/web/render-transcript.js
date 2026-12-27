// Renders a stored transcript (see lib/transcripts.js) as a standalone HTML page that looks like Discord.
const esc = (s = "") =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hex = (n) => (n == null ? null : "#" + Number(n).toString(16).padStart(6, "0"));
const fmtDate = (ms) =>
    new Date(ms).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
const fmtTime = (ms) =>
    new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

function relTime(ms) {
    const d = (ms - Date.now()) / 1000;
    const a = Math.abs(d);
    const [n, u] =
        a < 60 ? [a, "second"] : a < 3600 ? [a / 60, "minute"] : a < 86400 ? [a / 3600, "hour"] : [a / 86400, "day"];
    const v = Math.round(n);
    const s = `${v} ${u}${v === 1 ? "" : "s"}`;
    return d >= 0 ? `in ${s}` : `${s} ago`;
}

/** Discord-flavoured markdown → HTML. `mentions` resolves <@id>, <@&id>, <#id>. */
export function md(text = "", mentions = {}, { inline = false } = {}) {
    const blocks = [];
    const keep = (html) => `\u0000${blocks.push(html) - 1}\u0000`;
    let s = String(text);
    s = s.replace(/```(?:([\w+-]+)\n)?([\s\S]*?)```/g, (_, lang, code) =>
        keep(`<pre class="cb"><code>${esc(code.replace(/^\n|\n$/g, ""))}</code></pre>`),
    );
    s = s.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code class="ic">${esc(c)}</code>`));
    s = esc(s);
    // mentions & special tokens (escaped form: &lt;@123&gt;)
    s = s.replace(/&lt;@!?(\d+)&gt;/g, (_, id) =>
        keep(`<span class="mention">@${esc(mentions.users?.[id] || "unknown-user")}</span>`),
    );
    s = s.replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => {
        const r = mentions.roles?.[id];
        const c = r?.color && r.color !== "#000000" ? r.color : null;
        return keep(
            `<span class="mention"${c ? ` style="color:${c};background:${c}22"` : ""}>@${esc(r?.name || "role")}</span>`,
        );
    });
    s = s.replace(/&lt;#(\d+)&gt;/g, (_, id) =>
        keep(`<span class="mention">#${esc(mentions.channels?.[id] || "channel")}</span>`),
    );
    s = s.replace(/&lt;t:(\d+)(?::([tTdDfFR]))?&gt;/g, (_, t, f) =>
        keep(
            `<span class="ts" title="${esc(fmtDate(t * 1000))}">${esc(f === "R" ? relTime(t * 1000) : fmtDate(t * 1000))}</span>`,
        ),
    );
    s = s.replace(/&lt;(a?):(\w+):(\d+)&gt;/g, (_, a, n, id) =>
        keep(
            `<img class="emoji" alt=":${n}:" src="https://cdn.discordapp.com/emojis/${id}.${a ? "gif" : "png"}?size=48">`,
        ),
    );
    s = s.replace(/@(everyone|here)\b/g, (_, w) => keep(`<span class="mention">@${w}</span>`));
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) =>
        keep(`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`),
    );
    s = s.replace(/(https?:\/\/[^\s<]+[^\s<.,:;"')\]])/g, (u) =>
        keep(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`),
    );
    s = s
        .replace(/\*\*\*(.+?)\*\*\*/g, "<b><i>$1</i></b>")
        .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
        .replace(/__(.+?)__/g, "<u>$1</u>")
        .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, "$1<i>$2</i>")
        .replace(/(^|\W)_(.+?)_(?!\w)/g, "$1<i>$2</i>")
        .replace(/~~(.+?)~~/g, "<s>$1</s>")
        .replace(/\|\|(.+?)\|\|/g, '<span class="spoiler" onclick="this.classList.add(\'shown\')">$1</span>');
    if (!inline) {
        const out = [];
        let quote = [];
        const flush = () => {
            if (quote.length) {
                out.push(`<blockquote>${quote.join("<br>")}</blockquote>`);
                quote = [];
            }
        };
        for (const line of s.split("\n")) {
            const q = line.match(/^&gt; ?(.*)$/);
            if (q) {
                quote.push(q[1]);
                continue;
            }
            flush();
            const h = line.match(/^(#{1,3}) (.+)$/);
            const sub = line.match(/^-# (.+)$/);
            const li = line.match(/^\s*[-*] (.+)$/);
            if (h) out.push(`<div class="h${h[1].length}">${h[2]}</div>`);
            else if (sub) out.push(`<div class="subtext">${sub[1]}</div>`);
            else if (li) out.push(`<div class="li">• ${li[1]}</div>`);
            else out.push(line + "<br>");
        }
        flush();
        s = out.join("").replace(/(<br>)+$/, "");
    }
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[i]);
}

function embedHtml(e, mentions) {
    const color = hex(e.color) || "#1e1f22";
    const fields = (e.fields || [])
        .map(
            (f) =>
                `<div class="field${f.inline ? " inline" : ""}"><div class="fname">${md(f.name, mentions, { inline: true })}</div><div class="fval">${md(f.value, mentions)}</div></div>`,
        )
        .join("");
    return `<div class="embed" style="border-left-color:${color}"><div class="embed-body">
    ${e.author ? `<div class="eauthor">${e.author.icon_url ? `<img src="${esc(e.author.icon_url)}">` : ""}${esc(e.author.name)}</div>` : ""}
    ${e.title ? `<div class="etitle">${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${md(e.title, mentions, { inline: true })}</a>` : md(e.title, mentions, { inline: true })}</div>` : ""}
    ${e.description ? `<div class="edesc">${md(e.description, mentions)}</div>` : ""}
    ${fields ? `<div class="fields">${fields}</div>` : ""}
    ${e.image?.url ? `<img class="eimage" src="${esc(e.image.url)}" loading="lazy">` : ""}
    ${e.footer || e.timestamp ? `<div class="efooter">${e.footer?.icon_url ? `<img src="${esc(e.footer.icon_url)}">` : ""}${esc(e.footer?.text || "")}${e.footer?.text && e.timestamp ? " • " : ""}${e.timestamp ? esc(fmtDate(Date.parse(e.timestamp))) : ""}</div>` : ""}
  </div>${e.thumbnail?.url ? `<img class="ethumb" src="${esc(e.thumbnail.url)}" loading="lazy">` : ""}</div>`;
}

const BTN = { 1: "primary", 2: "secondary", 3: "success", 4: "danger", 5: "link", 6: "primary" };
function componentsHtml(rows = []) {
    return rows
        .map(
            (r) =>
                `<div class="crow">${(r.components || [])
                    .map((c) => {
                        const emoji = c.emoji
                            ? c.emoji.id
                                ? `<img class="emoji" src="https://cdn.discordapp.com/emojis/${c.emoji.id}.png?size=32">`
                                : esc(c.emoji.name)
                            : "";
                        if (c.type === 2) {
                            const inner = `${emoji}${c.label ? `<span>${esc(c.label)}</span>` : ""}${c.style === 5 ? '<span class="ext">↗</span>' : ""}`;
                            return c.style === 5 && c.url
                                ? `<a class="btn link" href="${esc(c.url)}" target="_blank" rel="noopener">${inner}</a>`
                                : `<span class="btn ${BTN[c.style] || "secondary"}">${inner}</span>`;
                        }
                        if ([3, 5, 6, 7, 8].includes(c.type))
                            return `<span class="select">${esc(c.placeholder || "Make a selection")}<span class="chev">⌄</span></span>`;
                        return "";
                    })
                    .join("")}</div>`,
        )
        .join("");
}

function messageHtml(m, prev, mentions) {
    const grouped =
        prev &&
        prev.author.id === m.author.id &&
        m.ts - prev.ts < 7 * 60_000 &&
        !m.reply &&
        !m.embeds.length === !prev.embeds.length;
    const mm = {
        ...mentions,
        users: { ...mentions.users, ...m.mentions?.users },
        roles: { ...mentions.roles, ...m.mentions?.roles },
        channels: { ...mentions.channels, ...m.mentions?.channels },
    };
    const name = m.author.nick || m.author.name;
    const atts = (m.attachments || [])
        .map((a) =>
            a.type?.startsWith("image/")
                ? `<a href="${esc(a.url)}" target="_blank" rel="noopener"><img class="att-img" src="${esc(a.url)}" loading="lazy"></a>`
                : `<a class="att-file" href="${esc(a.url)}" target="_blank" rel="noopener">📎 ${esc(a.name)} <small>${Math.ceil((a.size || 0) / 1024)} KB</small></a>`,
        )
        .join("");
    const body = `${m.content ? `<div class="content">${md(m.content, mm)}${m.edited ? ' <span class="edited">(edited)</span>' : ""}</div>` : ""}
    ${(m.embeds || []).map((e) => embedHtml(e, mm)).join("")}${atts}${(m.stickers || []).map((s) => `<img class="sticker" src="${esc(s.url)}">`).join("")}
    ${componentsHtml(m.components)}${m.reactions?.length ? `<div class="reactions">${m.reactions.map((r) => `<span class="reaction">${esc(r.emoji)} ${r.count}</span>`).join("")}</div>` : ""}`;
    if (grouped)
        return `<div class="msg grouped" id="m${m.id}"><span class="gtime">${fmtTime(m.ts)}</span><div class="mbody">${body}</div></div>`;
    return `<div class="msg" id="m${m.id}"><img class="avatar" src="${esc(m.author.avatar)}" loading="lazy"><div class="mbody">
    <div class="mhead"><span class="name"${m.author.color ? ` style="color:${m.author.color}"` : ""}>${esc(name)}</span>${m.author.bot ? '<span class="app">APP</span>' : ""}<span class="time">${esc(fmtDate(m.ts))}</span></div>${body}</div></div>`;
}

export function renderTranscript(row, { download = false } = {}) {
    const d = row.data;
    const g = d.guild || {};
    const mentions = { users: {}, roles: {}, channels: {} };
    const parts = [];
    let prev = null;
    let lastDay = "";
    for (const m of d.messages) {
        const day = new Date(m.ts).toDateString();
        if (day !== lastDay) {
            parts.push(
                `<div class="divider"><span>${esc(new Date(m.ts).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" }))}</span></div>`,
            );
            lastDay = day;
            prev = null;
        }
        parts.push(messageHtml(m, prev, mentions));
        prev = m;
    }
    const t = d.ticket || {};
    const info = [
        t.type && `${esc(t.type)}${t.mode ? ` · ${esc(t.mode)}` : ""}`,
        t.id && `Ticket #${String(t.id).padStart(4, "0")}`,
        `${d.messages.length} messages`,
        `Saved ${esc(fmtDate(d.createdAt))}`,
    ]
        .filter(Boolean)
        .join(" · ");
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(row.title)} · ${esc(g.name || "Transcript")}</title>
${g.icon ? `<link rel="icon" href="${esc(g.icon)}">` : ""}
<style>${CSS}</style></head><body>
<header><div class="brand">${g.icon ? `<img src="${esc(g.icon)}">` : ""}<div><div class="gname">${esc(g.name || "Transcript")}</div><div class="cname"># ${esc(d.channel?.name || row.title)}</div></div></div>
<div class="hinfo">${info}</div>
${download ? "" : `<a class="dl" href="?download=1">⬇ Download HTML</a>`}</header>
<main>${parts.join("\n") || '<p class="empty">No messages.</p>'}</main>
<footer>Transcript of <b>${esc(row.title)}</b>${g.invite ? ` in <a href="${esc(g.invite)}" target="_blank" rel="noopener">${esc(g.name)}</a>` : ""}${row.expires_at && !download ? ` · available until ${esc(fmtDate(new Date(row.expires_at).getTime()))}` : ""}</footer>
</body></html>`;
}

const CSS = `*{box-sizing:border-box}body{margin:0;background:#313338;color:#dbdee1;font:16px/1.375 "gg sans","Noto Sans","Helvetica Neue",Helvetica,Arial,sans-serif}
a{color:#00a8fc;text-decoration:none}a:hover{text-decoration:underline}
header{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding:10px 20px;background:#2b2d31;border-bottom:1px solid #1f2023;box-shadow:0 1px 0 rgba(0,0,0,.2)}
.brand{display:flex;align-items:center;gap:12px}.brand img{width:40px;height:40px;border-radius:12px}.gname{font-weight:700;color:#f2f3f5}.cname{color:#949ba4;font-size:14px}
.hinfo{color:#949ba4;font-size:13px;flex:1}.dl{background:#5865f2;color:#fff;padding:7px 14px;border-radius:4px;font-size:14px;font-weight:500}.dl:hover{background:#4752c4;text-decoration:none}
main{padding:16px 0 32px;max-width:1100px}footer{padding:16px 20px;color:#949ba4;font-size:13px;border-top:1px solid #3f4147}
.divider{display:flex;align-items:center;margin:20px 16px 8px;color:#949ba4;font-size:12px;font-weight:600}.divider:before,.divider:after{content:"";flex:1;height:1px;background:#3f4147}.divider span{padding:0 8px}
.msg{display:flex;gap:16px;padding:2px 48px 2px 16px;margin-top:17px;position:relative}.msg:hover{background:#2e3035}.msg.grouped{margin-top:0}
.avatar{width:40px;height:40px;border-radius:50%;flex:none;margin-top:2px}.mbody{min-width:0;flex:1}
.gtime{width:40px;flex:none;font-size:11px;color:#949ba4;text-align:right;padding-top:4px;visibility:hidden}.msg.grouped:hover .gtime{visibility:visible}
.mhead{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.name{font-weight:500;color:#f2f3f5}.time{font-size:12px;color:#949ba4;margin-left:2px}
.app{background:#5865f2;color:#fff;font-size:10px;font-weight:600;padding:1px 5px;border-radius:3px;line-height:15px}
.content{white-space:normal;word-wrap:break-word}.edited{font-size:10px;color:#949ba4}
.mention{background:rgba(88,101,242,.3);color:#c9cdfb;border-radius:3px;padding:0 2px;font-weight:500}.ts{background:rgba(255,255,255,.06);border-radius:3px;padding:0 2px}
.emoji{width:22px;height:22px;vertical-align:-5px}.ic{background:#2b2d31;border:1px solid #1e1f22;border-radius:4px;padding:1px 4px;font-size:85%;font-family:Consolas,monospace}
.cb{background:#2b2d31;border:1px solid #1e1f22;border-radius:4px;padding:8px 10px;margin:6px 0;white-space:pre-wrap;font:14px/1.4 Consolas,"Courier New",monospace;max-width:90%}
blockquote{margin:2px 0;padding:0 0 0 12px;border-left:4px solid #4e5058}.h1{font-size:24px;font-weight:700;margin:8px 0 4px;color:#f2f3f5}.h2{font-size:20px;font-weight:700;margin:8px 0 4px;color:#f2f3f5}.h3{font-size:16px;font-weight:700;margin:8px 0 2px;color:#f2f3f5}
.subtext{font-size:13px;color:#949ba4}.li{padding-left:6px}.spoiler{background:#1e1f22;color:transparent;border-radius:3px;cursor:pointer}.spoiler.shown{color:inherit;background:rgba(255,255,255,.1)}
.embed{display:flex;max-width:520px;background:#2b2d31;border-left:4px solid;border-radius:4px;margin-top:4px;padding:8px 16px 16px 12px;gap:16px}.embed-body{min-width:0;flex:1}
.eauthor{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:#f2f3f5;margin-top:8px}.eauthor img{width:24px;height:24px;border-radius:50%}
.etitle{font-weight:600;color:#f2f3f5;margin-top:8px}.edesc{font-size:14px;margin-top:8px}.fields{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.field{flex:1 1 100%;min-width:0}.field.inline{flex:1 1 30%}.fname{font-size:14px;font-weight:600;color:#f2f3f5;margin-bottom:2px}.fval{font-size:14px}
.eimage{max-width:100%;border-radius:4px;margin-top:16px}.ethumb{width:80px;height:80px;object-fit:contain;border-radius:4px;margin-top:8px}
.efooter{display:flex;align-items:center;gap:8px;font-size:12px;color:#b5bac1;margin-top:8px}.efooter img{width:20px;height:20px;border-radius:50%}
.crow{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:2px 16px;border-radius:4px;font-size:14px;font-weight:500;color:#fff;cursor:default}
.btn.primary{background:#5865f2}.btn.secondary{background:#4e5058}.btn.success{background:#248046}.btn.danger{background:#da373c}.btn.link{background:#4e5058;color:#fff;cursor:pointer}.btn.link:hover{background:#6d6f78;text-decoration:none}.ext{font-size:12px}
.select{display:flex;justify-content:space-between;align-items:center;width:400px;max-width:100%;height:40px;padding:0 12px;background:#1e1f22;border-radius:4px;color:#949ba4;font-size:14px}
.att-img{max-width:400px;max-height:350px;border-radius:8px;margin-top:6px;display:block}.att-file{display:inline-block;background:#2b2d31;border:1px solid #1e1f22;border-radius:8px;padding:10px 14px;margin-top:6px}
.sticker{width:160px;height:160px}.reactions{display:flex;gap:4px;margin-top:4px}.reaction{background:#2b2d31;border:1px solid #3f4147;border-radius:8px;padding:2px 6px;font-size:14px}
.empty{padding:20px;color:#949ba4}@media(max-width:600px){.msg{padding-right:12px}.embed{max-width:100%}.select{width:100%}}`;
