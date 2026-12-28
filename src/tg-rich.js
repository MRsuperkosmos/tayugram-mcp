// Rich messages: articles with headings, lists and pictures between paragraphs.
// GramJS does not know them yet, so these calls go through tl-modern.js.
import path from "node:path";
import fs from "node:fs";
import { Api, helpers } from "telegram";
import { CustomFile } from "telegram/client/uploads.js";
import { LAYER } from "telegram/tl/AllTLObjects.js";
import { modernRequest } from "./tl-modern.js";
import { S, obj, CHAT, iso } from "./tooldef.js";

const plain = (text) => ({ _: "textPlain", text });
const empty = { _: "textEmpty" };
const noCaption = { _: "pageCaption", text: empty, credit: empty };
const INLINE = /\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/;

export function richText(source) {
  const texts = [];
  let rest = String(source ?? "");
  for (let m; (m = rest.match(INLINE)); rest = rest.slice(m.index + m[0].length)) {
    if (m.index) texts.push(plain(rest.slice(0, m.index)));
    if (m[1]) texts.push({ _: "textBold", text: richText(m[1]) });
    else if (m[2]) texts.push({ _: "textItalic", text: richText(m[2]) });
    else if (m[3]) texts.push({ _: "textFixed", text: plain(m[3]) });
    else texts.push({ _: "textUrl", text: richText(m[4]), url: m[5], webpage_id: 0n });
  }
  if (rest) texts.push(plain(rest));
  return texts.length === 0 ? empty : texts.length === 1 ? texts[0] : { _: "textConcat", texts };
}

function textOf(t) {
  if (!t) return "";
  switch (t._) {
    case "textEmpty": return "";
    case "textPlain": return t.text;
    case "textConcat": return t.texts.map(textOf).join("");
    case "textBold": return `**${textOf(t.text)}**`;
    case "textItalic": return `__${textOf(t.text)}__`;
    case "textFixed": return "`" + textOf(t.text) + "`";
    case "textUrl": return `[${textOf(t.text)}](${t.url})`;
    case "textCustomEmoji": return t.alt;
    case "textMath": return t.source;
    default: return textOf(t.text);
  }
}

function describe(b) {
  const o = { type: b._.replace(/^pageBlock/, "") };
  for (const [k, v] of Object.entries(b)) {
    if (k === "_") continue;
    if (v?._?.startsWith("text")) { const s = textOf(v); if (s) o[k] = s; }
    else if (v?._ === "pageCaption") { const s = textOf(v.text); if (s) o.caption = s; }
    else if (v?._?.startsWith("pageBlock")) o[k] = describe(v);
    else if (Array.isArray(v)) o[k] = v.map((x) => (x?._ ? describe(x) : x));
    else o[k] = v;
  }
  return o;
}

function block(b, photo) {
  const text = () => richText(b.text);
  if (/^h[1-6]$/.test(b.type)) return { _: "pageBlockHeading" + b.type[1], text: text() };
  switch (b.type) {
    case "p": return { _: "pageBlockParagraph", text: text() };
    case "footer": return { _: "pageBlockFooter", text: text() };
    case "divider": return { _: "pageBlockDivider" };
    case "quote": return { _: "pageBlockBlockquote", text: text(), caption: richText(b.caption) };
    case "list": return { _: "pageBlockList", items: b.items.map((i) => ({ _: "pageListItemText", text: richText(i) })) };
    case "details": return { _: "pageBlockDetails", open: !!b.open, title: text(), blocks: b.blocks.map((x) => block(x, photo)) };
    case "slideshow": return { _: "pageBlockSlideshow", items: b.filePaths.map((f) => block({ type: "photo", filePath: f }, photo)), caption: { ...noCaption, text: richText(b.caption) } };
    case "photo": return { _: "pageBlockPhoto", photo_id: photo(b.filePath).id, caption: { ...noCaption, text: richText(b.caption) } };
    default: throw new Error(`Unknown block type "${b.type}"`);
  }
}

const filesOf = (blocks) => blocks.flatMap((b) => [...(b.filePath ? [b.filePath] : []), ...(b.filePaths || []), ...filesOf(b.blocks || [])]);

export const methods = {
  async _modern(call) {
    const c = await this.ensureAuthorized();
    return (await c.invoke(modernRequest(call, c._initRequest))).value;
  },
  // The layer of the last request sticks to the connection; hand it back to GramJS.
  async _legacyLayer() {
    const c = await this.ensureAuthorized();
    const { apiId, deviceModel, systemVersion, appVersion, systemLangCode, langPack, langCode } = c._initRequest;
    const query = new Api.InitConnection({ apiId, deviceModel, systemVersion, appVersion, systemLangCode, langPack, langCode, query: new Api.updates.GetState() });
    await c.invoke(new Api.InvokeWithLayer({ layer: LAYER, query }));
  },
  async _modernPeer(ref) {
    const c = await this.ensureAuthorized();
    const p = await c.getInputEntity(await this.resolve(ref));
    const long = (v) => BigInt(v.toString());
    if (p.className === "InputPeerSelf") return { _: "inputPeerSelf" };
    if (p.className === "InputPeerUser") return { _: "inputPeerUser", user_id: long(p.userId), access_hash: long(p.accessHash) };
    if (p.className === "InputPeerChannel") return { _: "inputPeerChannel", channel_id: long(p.channelId), access_hash: long(p.accessHash) };
    if (p.className === "InputPeerChat") return { _: "inputPeerChat", chat_id: long(p.chatId) };
    throw new Error("Unsupported peer " + p.className);
  },
  async readRich(ref, id) {
    const peer = await this._modernPeer(ref);
    try {
      const r = await this._modern({ _: "messages.getHistory", peer, offset_id: Number(id) + 1, offset_date: 0, add_offset: 0, limit: 1, max_id: 0, min_id: 0, hash: 0n });
      let m = r.messages.find((x) => x.id === Number(id));
      if (!m) throw new Error("Message not found");
      if (m.rich_message?.part) {
        const full = await this._modern({ _: "messages.getRichMessage", peer, id: Number(id) });
        m = full.messages.find((x) => x.id === Number(id)) || m;
      }
      return { id: m.id, date: iso(m.date), text: m.message || undefined, media: m.media?._, rich: m.rich_message ? { photos: m.rich_message.photos.length, blocks: m.rich_message.blocks.map(describe) } : null };
    } finally {
      await this._legacyLayer();
    }
  },
  async sendRich(ref, blocks, { silent = false } = {}) {
    if (!Array.isArray(blocks) || !blocks.length) throw new Error("blocks is required");
    const files = [...new Set(filesOf(blocks))];
    for (const f of files) if (!fs.existsSync(f)) throw new Error("File not found: " + f);
    const c = await this.ensureAuthorized();
    const peer = await this._modernPeer(ref);
    const photos = new Map(files.map((f) => [f, { id: 0n }]));
    blocks.map((b) => block(b, (f) => photos.get(f)));
    try {
      for (const f of files) {
        const up = await c.uploadFile({ file: new CustomFile(path.basename(f), fs.statSync(f).size, f), workers: 1 });
        const file = up.className === "InputFileBig"
          ? { _: "inputFileBig", id: BigInt(up.id.toString()), parts: up.parts, name: up.name }
          : { _: "inputFile", id: BigInt(up.id.toString()), parts: up.parts, name: up.name, md5_checksum: up.md5Checksum || "" };
        const { photo } = await this._modern({ _: "messages.uploadMedia", peer, media: { _: "inputMediaUploadedPhoto", file } });
        photos.set(f, { _: "inputPhoto", id: photo.id, access_hash: photo.access_hash, file_reference: photo.file_reference });
      }
      const rich = { _: "inputRichMessage", blocks: blocks.map((b) => block(b, (f) => photos.get(f))), ...(files.length && { photos: [...photos.values()] }) };
      const r = await this._modern({ _: "messages.sendMessage", peer, message: "", silent, random_id: BigInt(helpers.generateRandomLong().toString()), rich_message: rich });
      const sent = (r.updates || []).map((u) => u.message).find((m) => m?._ === "message");
      return { ok: true, id: r.id ?? sent?.id, rich: !!sent?.rich_message, blocks: sent?.rich_message?.blocks.length, photos: files.length };
    } finally {
      await this._legacyLayer();
    }
  },
};

export const tools = (tg) => [
  {
    name: "tg_read_rich",
    description: "Read a rich message (article with headings, lists and pictures inside the text) that tg_read_messages shows as MessageMediaUnsupported.",
    inputSchema: obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]),
    run: (a) => tg.readRich(a.chat, a.messageId),
  },
  {
    name: "tg_send_rich",
    description: "Send a rich message (article). blocks: [{type:'h1'..'h6'|'p'|'quote'|'footer', text}, {type:'list', items:[text]}, {type:'photo', filePath, caption}, {type:'slideshow', filePaths, caption}, {type:'details', text, open, blocks}, {type:'divider'}]. Text supports **bold**, __italic__, `code`, [label](url).",
    inputSchema: obj({ chat: CHAT, blocks: { type: "array", items: { type: "object" } }, silent: S("boolean") }, ["chat", "blocks"]),
    run: (a) => tg.sendRich(a.chat, a.blocks, a),
    mutating: true,
  },
];
