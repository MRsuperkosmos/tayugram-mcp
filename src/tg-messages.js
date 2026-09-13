// Extra message-level operations: rich sends (sticker, dice, location, contact,
// album, video note, view-once), scheduled messages, reactions/readers lists,
// translation, threads, drafts, counters, mentions, polls, bot buttons,
// inline bots, saved-messages sub-chats. Methods are mixed into TgClient.
import fs from "node:fs";
import path from "node:path";
import { Api, utils, helpers } from "telegram";
import { CustomFile } from "telegram/client/uploads.js";
import bigInt from "big-integer";
import { serializeMessage, serializeEntity, describeMedia } from "./tg.js";
import { S, obj, ARR, CHAT, DEFAULT_OUT, iso, str, unix, clean } from "./tooldef.js";

const rnd = () => helpers.generateRandomLong();

function entMap(r) {
  const m = new Map();
  for (const u of r.users || []) m.set(str(utils.getPeerId(u)), u);
  for (const c of r.chats || []) m.set(str(utils.getPeerId(c)), c);
  return m;
}
const nameOf = (map, id) => {
  const e = map.get(str(id));
  return e ? utils.getDisplayName(e) || e.username : undefined;
};

export const methods = {
  async _sendMedia(ref, media, { caption = "", replyTo = null, silent = false, scheduleAt = null, parseMode = null, topicId = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const params = { file: media, message: caption || "", silent };
    if (replyTo) params.replyTo = Number(replyTo);
    if (topicId) params.topMsgId = Number(topicId);
    if (parseMode) params.parseMode = parseMode;
    if (scheduleAt) params.schedule = unix(scheduleAt);
    const m = await c.sendMessage(e, params);
    return { ok: true, chat: serializeEntity(e), message: serializeMessage(m) };
  },

  async stickerSet(shortName) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetStickerSet({ stickerset: new Api.InputStickerSetShortName({ shortName }), hash: 0 }));
    const emojiOf = new Map();
    for (const p of r.packs || []) for (const d of p.documents || []) emojiOf.set(str(d), (emojiOf.get(str(d)) || "") + p.emoticon);
    return { set: { id: str(r.set.id), title: r.set.title, shortName: r.set.shortName, count: r.set.count, animated: !!r.set.animated, videos: !!r.set.videos, emojis: !!r.set.emojis, installed: !!r.set.installedDate, official: !!r.set.official }, stickers: (r.documents || []).map((d, i) => ({ index: i, id: str(d.id), emoji: emojiOf.get(str(d.id)) || "", mime: d.mimeType, size: Number(d.size) })), _docs: r.documents };
  },

  async sendSticker(ref, { set, index = null, emoji = null, replyTo = null, silent = false } = {}) {
    const s = await this.stickerSet(set);
    let doc = null;
    if (index !== null && index !== undefined) doc = s._docs[Number(index)];
    else if (emoji) {
      const i = s.stickers.findIndex((x) => x.emoji.includes(emoji));
      doc = i >= 0 ? s._docs[i] : null;
    } else doc = s._docs[0];
    if (!doc) throw new Error("Sticker not found in set " + set);
    const media = new Api.InputMediaDocument({ id: new Api.InputDocument({ id: doc.id, accessHash: doc.accessHash, fileReference: doc.fileReference }) });
    return this._sendMedia(ref, media, { replyTo, silent });
  },

  async sendDice(ref, { emoji = "🎲", replyTo = null, silent = false } = {}) {
    const r = await this._sendMedia(ref, new Api.InputMediaDice({ emoticon: emoji }), { replyTo, silent });
    return { ...r, value: r.message?.media?.value };
  },

  async sendLocation(ref, { lat, long, title = null, address = null, replyTo = null, silent = false } = {}) {
    const geoPoint = new Api.InputGeoPoint({ lat: Number(lat), long: Number(long) });
    const media = title ? new Api.InputMediaVenue({ geoPoint, title, address: address || "", provider: "", venueId: "", venueType: "" }) : new Api.InputMediaGeoPoint({ geoPoint });
    return this._sendMedia(ref, media, { replyTo, silent });
  },

  async sendContact(ref, { phone, firstName, lastName = "", replyTo = null, silent = false } = {}) {
    return this._sendMedia(ref, new Api.InputMediaContact({ phoneNumber: phone, firstName, lastName, vcard: "" }), { replyTo, silent });
  },

  async sendAlbum(ref, filePaths, { caption = "", replyTo = null, silent = false, parseMode = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    for (const p of filePaths) if (!fs.existsSync(p)) throw new Error("File not found: " + p);
    const params = { file: filePaths, caption, silent };
    if (replyTo) params.replyTo = Number(replyTo);
    if (parseMode) params.parseMode = parseMode;
    const r = await c.sendFile(e, params);
    const list = (Array.isArray(r) ? r : [r]).flat().filter((m) => m && m.id);
    return { ok: true, chat: serializeEntity(e), count: list.length, messages: list.map((m) => serializeMessage(m)) };
  },

  async sendVideoNote(ref, filePath, { replyTo = null, silent = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (!fs.existsSync(filePath)) throw new Error("File not found: " + filePath);
    const params = { file: filePath, videoNote: true, silent };
    if (replyTo) params.replyTo = Number(replyTo);
    const m = await c.sendFile(e, params);
    return { ok: true, message: serializeMessage(m) };
  },

  async sendViewOnce(ref, filePath, { caption = "", ttlSeconds = 2147483647 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (!fs.existsSync(filePath)) throw new Error("File not found: " + filePath);
    const st = fs.statSync(filePath);
    const up = await c.uploadFile({ file: new CustomFile(path.basename(filePath), st.size, filePath), workers: 1 });
    const isPhoto = /\.(jpe?g|png|webp)$/i.test(filePath);
    const media = isPhoto ? new Api.InputMediaUploadedPhoto({ file: up, ttlSeconds }) : new Api.InputMediaUploadedDocument({ file: up, mimeType: /\.mp4$/i.test(filePath) ? "video/mp4" : "application/octet-stream", attributes: [new Api.DocumentAttributeFilename({ fileName: path.basename(filePath) })], ttlSeconds });
    return this._sendMedia(e, media, { caption });
  },

  async sendQuoteReply(ref, messageId, text, { quoteText, topicId = null, parseMode = null, silent = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const req = new Api.messages.SendMessage({
      peer: e,
      message: text,
      randomId: rnd(),
      silent,
      replyTo: new Api.InputReplyToMessage({ replyToMsgId: Number(messageId), quoteText: quoteText || undefined, topMsgId: topicId ? Number(topicId) : undefined }),
    });
    const r = await c.invoke(req);
    const m = c._getResponseMessage(req, r, e);
    return { ok: true, message: serializeMessage(m) };
  },

  // ---- scheduled ----
  async listScheduled(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetScheduledHistory({ peer: e, hash: bigInt.zero }));
    return { chat: serializeEntity(e), count: (r.messages || []).length, messages: (r.messages || []).map((m) => ({ id: m.id, scheduledFor: iso(m.date), text: m.message ?? "", media: describeMedia(m.media) || undefined })) };
  },
  async sendScheduledNow(ref, ids) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.SendScheduledMessages({ peer: e, id: ids.map(Number) }));
    return { ok: true, sent: ids };
  },
  async deleteScheduled(ref, ids) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.DeleteScheduledMessages({ peer: e, id: ids.map(Number) }));
    return { ok: true, deleted: ids };
  },
  async editScheduled(ref, id, text, { scheduleAt = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    let scheduleDate = scheduleAt ? unix(scheduleAt) : undefined;
    if (!scheduleDate) {
      const r = await c.invoke(new Api.messages.GetScheduledHistory({ peer: e, hash: bigInt.zero }));
      scheduleDate = (r.messages || []).find((m) => m.id === Number(id))?.date;
      if (!scheduleDate) throw new Error("Scheduled message not found");
    }
    await c.invoke(new Api.messages.EditMessage({ peer: e, id: Number(id), message: text, scheduleDate }));
    return { ok: true, scheduledFor: iso(scheduleDate) };
  },

  // ---- message meta ----
  async messageLink(ref, messageId, { thread = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (e instanceof Api.Channel) {
      const r = await c.invoke(new Api.channels.ExportMessageLink({ channel: e, id: Number(messageId), thread }));
      return { link: r.link, html: r.html };
    }
    if (e instanceof Api.User && e.username) return { link: `https://t.me/${e.username}`, note: "Private messages have no public links; this is the user's profile link." };
    return { link: null, note: "Only channels/supergroups have message links." };
  },

  async reactionsList(ref, messageId, { emoji = null, limit = 100 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetMessageReactionsList({ peer: e, id: Number(messageId), reaction: emoji ? new Api.ReactionEmoji({ emoticon: emoji }) : undefined, limit }));
    const m = entMap(r);
    return { count: r.count, reactions: (r.reactions || []).map((x) => ({ userId: str(utils.getPeerId(x.peerId)), user: nameOf(m, utils.getPeerId(x.peerId)), emoji: x.reaction?.emoticon ?? x.reaction?.documentId?.toString(), date: iso(x.date) })) };
  },

  async readParticipants(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetMessageReadParticipants({ peer: e, msgId: Number(messageId) }));
    const out = [];
    for (const x of r) {
      const uid = str(x.userId ?? x);
      let name;
      try { name = utils.getDisplayName(await c.getEntity(bigInt(uid))); } catch {}
      out.push({ userId: uid, user: name, readAt: x.date ? iso(x.date) : undefined });
    }
    return { count: out.length, readers: out };
  },

  async translate({ chat = null, messageIds = null, text = null, toLang = "en" } = {}) {
    const c = await this.ensureAuthorized();
    const params = { toLang };
    if (chat && messageIds) {
      params.peer = await this.resolve(chat);
      params.id = messageIds.map(Number);
    } else if (text) params.text = [new Api.TextWithEntities({ text, entities: [] })];
    else throw new Error("Give chat+messageIds or text");
    const r = await c.invoke(new Api.messages.TranslateText(params));
    return { toLang, translations: (r.result || []).map((t) => t.text) };
  },

  async getReplies(ref, messageId, { limit = 30, offsetId = 0 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetReplies({ peer: e, msgId: Number(messageId), offsetId, offsetDate: 0, addOffset: 0, limit, maxId: 0, minId: 0, hash: bigInt.zero }));
    const m = entMap(r);
    return { count: r.count ?? (r.messages || []).length, messages: (r.messages || []).map((x) => ({ id: x.id, date: iso(x.date), senderId: x.fromId ? str(utils.getPeerId(x.fromId)) : undefined, sender: x.fromId ? nameOf(m, utils.getPeerId(x.fromId)) : undefined, text: x.message ?? "", media: describeMedia(x.media) || undefined })) };
  },

  async discussionMessage(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetDiscussionMessage({ peer: e, msgId: Number(messageId) }));
    const m = entMap(r);
    return { messages: (r.messages || []).map((x) => ({ chatId: x.peerId ? str(utils.getPeerId(x.peerId)) : undefined, chat: x.peerId ? nameOf(m, utils.getPeerId(x.peerId)) : undefined, id: x.id, text: x.message ?? "" })), maxId: r.maxId, readInboxMaxId: r.readInboxMaxId, unreadCount: r.unreadCount };
  },

  // ---- drafts ----
  async saveDraft(ref, text, { replyTo = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.SaveDraft({ peer: e, message: text, replyTo: replyTo ? new Api.InputReplyToMessage({ replyToMsgId: Number(replyTo) }) : undefined }));
    return { ok: true };
  },
  async clearDraft(ref) {
    return this.saveDraft(ref, "");
  },
  async listDrafts() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetAllDrafts());
    const m = entMap(r);
    const out = [];
    for (const u of r.updates || []) {
      if (u instanceof Api.UpdateDraftMessage && u.draft instanceof Api.DraftMessage) {
        const id = utils.getPeerId(u.peer);
        out.push({ chatId: str(id), chat: nameOf(m, id), text: u.draft.message, date: iso(u.draft.date), replyToMsgId: u.draft.replyTo?.replyToMsgId });
      }
    }
    return { count: out.length, drafts: out };
  },

  // ---- counters / navigation ----
  async searchCounters(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const filters = { photos: Api.InputMessagesFilterPhotos, videos: Api.InputMessagesFilterVideo, documents: Api.InputMessagesFilterDocument, links: Api.InputMessagesFilterUrl, music: Api.InputMessagesFilterMusic, voice: Api.InputMessagesFilterVoice, gifs: Api.InputMessagesFilterGif, geo: Api.InputMessagesFilterGeo, contacts: Api.InputMessagesFilterContacts, roundVideos: Api.InputMessagesFilterRoundVideo, pinned: Api.InputMessagesFilterPinned };
    const names = Object.keys(filters);
    const r = await c.invoke(new Api.messages.GetSearchCounters({ peer: e, filters: names.map((n) => new filters[n]()) }));
    const out = {};
    r.forEach((x, i) => (out[names[i]] = x.count));
    return { chat: serializeEntity(e), counts: out };
  },

  async messagesAroundDate(ref, date, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const msgs = await c.getMessages(e, { offsetDate: unix(date), limit });
    const list = msgs.map((m) => serializeMessage(m)).sort((a, b) => a.id - b.id);
    return { chat: serializeEntity(e), date, count: list.length, messages: list };
  },

  async unreadMentions(ref, { limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetUnreadMentions({ peer: e, offsetId: 0, addOffset: 0, limit, maxId: 0, minId: 0 }));
    const m = entMap(r);
    return { count: r.count ?? (r.messages || []).length, messages: (r.messages || []).map((x) => ({ id: x.id, date: iso(x.date), sender: x.fromId ? nameOf(m, utils.getPeerId(x.fromId)) : undefined, text: x.message ?? "" })) };
  },
  async unreadReactions(ref, { limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetUnreadReactions({ peer: e, offsetId: 0, addOffset: 0, limit, maxId: 0, minId: 0 }));
    return { count: r.count ?? (r.messages || []).length, messages: (r.messages || []).map((x) => ({ id: x.id, date: iso(x.date), text: x.message ?? "", reactions: (x.reactions?.results || []).map((q) => ({ emoji: q.reaction?.emoticon, count: q.count })) })) };
  },
  async readMentionsAndReactions(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.ReadMentions({ peer: e }));
    await c.invoke(new Api.messages.ReadReactions({ peer: e }));
    return { ok: true };
  },
  async markUnread(ref, { unread = true } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.MarkDialogUnread({ unread, peer: new Api.InputDialogPeer({ peer: await c.getInputEntity(e) }) }));
    return { ok: true, unread };
  },

  // ---- polls ----
  async pollResults(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    if (!m?.media?.poll) throw new Error("Not a poll");
    return { messageId: m.id, ...describeMedia(m.media) };
  },
  async pollVotes(ref, messageId, { optionIndex = null, limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetPollVotes({ peer: e, id: Number(messageId), option: optionIndex !== null ? Buffer.from([Number(optionIndex)]) : undefined, limit }));
    const m = entMap(r);
    return { count: r.count, votes: (r.votes || []).map((v) => ({ userId: str(utils.getPeerId(v.peer)), user: nameOf(m, utils.getPeerId(v.peer)), option: v.option ? v.option[0] : undefined, date: iso(v.date) })) };
  },
  async retractVote(ref, messageId) {
    return this.vote(ref, messageId, []);
  },
  async closePoll(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    const p = m?.media?.poll;
    if (!p) throw new Error("Not a poll");
    const poll = new Api.Poll({ id: p.id, closed: true, question: p.question, answers: p.answers, publicVoters: p.publicVoters, multipleChoice: p.multipleChoice, quiz: p.quiz });
    await c.invoke(new Api.messages.EditMessage({ peer: e, id: m.id, media: new Api.InputMediaPoll({ poll }) }));
    return { ok: true, closed: true };
  },

  // ---- bots / buttons ----
  async getButtons(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    if (!m) throw new Error("Message not found");
    const rows = (m.replyMarkup?.rows || []).map((row, i) => row.buttons.map((b, j) => clean({ row: i, col: j, text: b.text, type: b.className.replace(/^KeyboardButton/, "") || "Text", url: b.url, data: b.data ? Buffer.from(b.data).toString("utf8") : undefined, query: b.query })));
    return { messageId: m.id, buttons: rows.flat() };
  },
  async clickButton(ref, messageId, { row = null, col = null, text = null, data = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    if (!m) throw new Error("Message not found");
    let r;
    if (data !== null) r = await c.invoke(new Api.messages.GetBotCallbackAnswer({ peer: e, msgId: m.id, data: Buffer.from(String(data)) }));
    else if (text !== null) r = await m.click({ text });
    else r = await m.click({ i: Number(row || 0), j: Number(col || 0) });
    if (r instanceof Api.messages.BotCallbackAnswer) return { ok: true, answer: r.message, alert: !!r.alert, url: r.url };
    return { ok: true, result: r?.className || typeof r };
  },
  async botInfo(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (!(e instanceof Api.User) || !e.bot) throw new Error("Not a bot");
    const f = await c.invoke(new Api.users.GetFullUser({ id: e }));
    const bi = f.fullUser.botInfo;
    return { bot: serializeEntity(e), description: bi?.description, commands: (bi?.commands || []).map((x) => ({ command: "/" + x.command, description: x.description })), menuButton: bi?.menuButton?.className, privacyPolicyUrl: bi?.privacyPolicyUrl, inlinePlaceholder: e.botInlinePlaceholder, canJoinGroups: !e.botNochats };
  },
  async startBot(ref, { param = "" } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.StartBot({ bot: e, peer: e, randomId: rnd(), startParam: param }));
    return { ok: true };
  },
  async inlineQuery(botRef, query, { chat = "me", offset = "" } = {}) {
    const c = await this.ensureAuthorized();
    const bot = await this.resolve(botRef);
    const peer = await this.resolve(chat);
    const r = await c.invoke(new Api.messages.GetInlineBotResults({ bot, peer, query, offset }));
    return { queryId: str(r.queryId), nextOffset: r.nextOffset, gallery: !!r.gallery, results: (r.results || []).map((x) => clean({ id: x.id, type: x.type, title: x.title, description: x.description, url: x.url, text: x.sendMessage?.message?.slice(0, 200) })) };
  },
  async sendInlineResult(ref, queryId, resultId, { replyTo = null, silent = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const req = new Api.messages.SendInlineBotResult({ peer: e, randomId: rnd(), queryId: bigInt(queryId), id: resultId, silent, replyTo: replyTo ? new Api.InputReplyToMessage({ replyToMsgId: Number(replyTo) }) : undefined });
    const r = await c.invoke(req);
    const m = c._getResponseMessage(req, r, e);
    return { ok: true, message: serializeMessage(m) };
  },

  // ---- views / reactions catalog ----
  async messageViews(ref, ids) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetMessagesViews({ peer: e, id: ids.map(Number), increment: false }));
    return { views: r.views.map((v, i) => ({ id: ids[i], views: v.views, forwards: v.forwards, replies: v.replies?.replies })) };
  },
  async availableReactions(ref = null) {
    const c = await this.ensureAuthorized();
    if (ref) {
      const e = await this.resolve(ref);
      let ar;
      if (e instanceof Api.Channel) ar = (await c.invoke(new Api.channels.GetFullChannel({ channel: e }))).fullChat.availableReactions;
      else if (e instanceof Api.Chat) ar = (await c.invoke(new Api.messages.GetFullChat({ chatId: e.id }))).fullChat.availableReactions;
      if (ar instanceof Api.ChatReactionsSome) return { mode: "some", reactions: ar.reactions.map((x) => x.emoticon ?? str(x.documentId)) };
      if (ar instanceof Api.ChatReactionsNone) return { mode: "none", reactions: [] };
      return { mode: "all" };
    }
    const r = await c.invoke(new Api.messages.GetAvailableReactions({ hash: 0 }));
    return { count: (r.reactions || []).length, reactions: (r.reactions || []).map((x) => ({ emoji: x.reaction, title: x.title, premium: !!x.premium, inactive: !!x.inactive })) };
  },
  async recentReactions({ top = false, limit = 30 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(top ? new Api.messages.GetTopReactions({ limit, hash: bigInt.zero }) : new Api.messages.GetRecentReactions({ limit, hash: bigInt.zero }));
    return { reactions: (r.reactions || []).map((x) => x.emoticon ?? `custom:${x.documentId}`) };
  },

  // ---- saved messages ----
  async savedDialogs({ limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetSavedDialogs({ offsetDate: 0, offsetId: 0, offsetPeer: new Api.InputPeerEmpty(), limit, hash: bigInt.zero }));
    const m = entMap(r);
    return { count: (r.dialogs || []).length, dialogs: (r.dialogs || []).map((d) => ({ peerId: str(utils.getPeerId(d.peer)), title: nameOf(m, utils.getPeerId(d.peer)), topMessage: d.topMessage, pinned: !!d.pinned })) };
  },
  async savedHistory(ref, { limit = 30 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetSavedHistory({ peer: e, offsetId: 0, offsetDate: 0, addOffset: 0, limit, maxId: 0, minId: 0, hash: bigInt.zero }));
    const m = entMap(r);
    return { count: (r.messages || []).length, messages: (r.messages || []).map((x) => ({ id: x.id, date: iso(x.date), from: x.fwdFrom?.fromId ? nameOf(m, utils.getPeerId(x.fwdFrom.fromId)) : x.fwdFrom?.fromName, text: x.message ?? "", media: describeMedia(x.media) || undefined })) };
  },
  async savedTags() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetSavedReactionTags({ hash: bigInt.zero }));
    return { tags: (r.tags || []).map((t) => ({ emoji: t.reaction?.emoticon ?? str(t.reaction?.documentId), title: t.title, count: t.count })) };
  },

  async downloadAllMedia(ref, { filter = "photos", limit = 20, outDir = DEFAULT_OUT } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const map = { photos: Api.InputMessagesFilterPhotos, videos: Api.InputMessagesFilterVideo, documents: Api.InputMessagesFilterDocument, voice: Api.InputMessagesFilterVoice, music: Api.InputMessagesFilterMusic, gifs: Api.InputMessagesFilterGif, photo_video: Api.InputMessagesFilterPhotoVideo };
    const F = map[filter];
    if (!F) throw new Error("filter must be one of " + Object.keys(map).join(", "));
    const msgs = await c.getMessages(e, { limit, filter: new F() });
    fs.mkdirSync(outDir, { recursive: true });
    const saved = [];
    for (const m of msgs) {
      if (!m.media) continue;
      try {
        const r = await this.downloadMedia(e, m.id, { outDir });
        saved.push({ id: m.id, ...r });
      } catch (err) {
        saved.push({ id: m.id, error: err.message });
      }
    }
    return { chat: serializeEntity(e), count: saved.length, files: saved };
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_send_sticker", "Send a sticker from a sticker set (by set short name, e.g. 'AnimatedEmojies') chosen by index or by emoji.", obj({ chat: CHAT, set: S("string"), index: S("number"), emoji: S("string"), replyTo: S("number"), silent: S("boolean") }, ["chat", "set"]), (a) => tg.sendSticker(a.chat, a), true),
  T("tg_sticker_set", "List stickers of a set (index, emoji, id). Use with tg_send_sticker.", obj({ set: S("string", { description: "short name from t.me/addstickers/<name>" }) }, ["set"]), async (a) => { const r = await tg.stickerSet(a.set); delete r._docs; return r; }),
  T("tg_send_dice", "Send an animated dice/dart/basketball/football/bowling/slot (🎲 🎯 🏀 ⚽ 🎳 🎰). Returns the rolled value.", obj({ chat: CHAT, emoji: S("string"), replyTo: S("number"), silent: S("boolean") }, ["chat"]), (a) => tg.sendDice(a.chat, a), true),
  T("tg_send_location", "Send a location (or a venue if title is given).", obj({ chat: CHAT, lat: S("number"), long: S("number"), title: S("string"), address: S("string"), replyTo: S("number"), silent: S("boolean") }, ["chat", "lat", "long"]), (a) => tg.sendLocation(a.chat, a), true),
  T("tg_send_contact", "Send a contact card.", obj({ chat: CHAT, phone: S("string"), firstName: S("string"), lastName: S("string"), replyTo: S("number"), silent: S("boolean") }, ["chat", "phone", "firstName"]), (a) => tg.sendContact(a.chat, a), true),
  T("tg_send_album", "Send several photos/videos as one album (2–10 files).", obj({ chat: CHAT, filePaths: ARR("string"), caption: S("string"), replyTo: S("number"), silent: S("boolean"), parseMode: S("string") }, ["chat", "filePaths"]), (a) => tg.sendAlbum(a.chat, a.filePaths, a), true),
  T("tg_send_video_note", "Send a round video message from an .mp4 file.", obj({ chat: CHAT, filePath: S("string"), replyTo: S("number"), silent: S("boolean") }, ["chat", "filePath"]), (a) => tg.sendVideoNote(a.chat, a.filePath, a), true),
  T("tg_send_view_once", "Send a self-destructing (view once, or ttlSeconds) photo/video to a private chat.", obj({ chat: CHAT, filePath: S("string"), caption: S("string"), ttlSeconds: S("number", { description: "omit for view-once" }) }, ["chat", "filePath"]), (a) => tg.sendViewOnce(a.chat, a.filePath, { caption: a.caption || "", ttlSeconds: a.ttlSeconds || 2147483647 }), true),
  T("tg_reply_with_quote", "Reply to a message quoting a specific part of its text (quoteText must be a substring of the original).", obj({ chat: CHAT, messageId: S("number"), text: S("string"), quoteText: S("string"), topicId: S("number"), silent: S("boolean") }, ["chat", "messageId", "text"]), (a) => tg.sendQuoteReply(a.chat, a.messageId, a.text, a), true),
  T("tg_list_scheduled", "List messages scheduled in a chat (id, time, text).", obj({ chat: CHAT }, ["chat"]), (a) => tg.listScheduled(a.chat)),
  T("tg_send_scheduled_now", "Send scheduled messages immediately.", obj({ chat: CHAT, ids: ARR("number") }, ["chat", "ids"]), (a) => tg.sendScheduledNow(a.chat, a.ids), true),
  T("tg_delete_scheduled", "Delete (cancel) scheduled messages you created.", obj({ chat: CHAT, ids: ARR("number") }, ["chat", "ids"]), (a) => tg.deleteScheduled(a.chat, a.ids), true),
  T("tg_edit_scheduled", "Edit the text (and optionally the time) of a scheduled message.", obj({ chat: CHAT, id: S("number"), text: S("string"), scheduleAt: S("string") }, ["chat", "id", "text"]), (a) => tg.editScheduled(a.chat, a.id, a.text, a), true),
  T("tg_message_link", "Get the public t.me link of a channel/supergroup message.", obj({ chat: CHAT, messageId: S("number"), thread: S("boolean") }, ["chat", "messageId"]), (a) => tg.messageLink(a.chat, a.messageId, a)),
  T("tg_reactions_list", "Who reacted to a message with what (groups/channels).", obj({ chat: CHAT, messageId: S("number"), emoji: S("string"), limit: S("number") }, ["chat", "messageId"]), (a) => tg.reactionsList(a.chat, a.messageId, a)),
  T("tg_read_participants", "Who has read a message (small groups, and private chats where read dates are visible).", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.readParticipants(a.chat, a.messageId)),
  T("tg_translate", "Translate messages (chat + messageIds) or arbitrary text with Telegram's translator.", obj({ chat: CHAT, messageIds: ARR("number"), text: S("string"), toLang: S("string", { description: "ISO code, default en" }) }), (a) => tg.translate({ chat: a.chat, messageIds: a.messageIds, text: a.text, toLang: a.toLang || "en" })),
  T("tg_get_replies", "Comments/replies thread of a channel post or forum message.", obj({ chat: CHAT, messageId: S("number"), limit: S("number"), offsetId: S("number") }, ["chat", "messageId"]), (a) => tg.getReplies(a.chat, a.messageId, { limit: a.limit || 30, offsetId: a.offsetId || 0 })),
  T("tg_discussion_message", "Find the discussion-group message that mirrors a channel post (to read/post comments).", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.discussionMessage(a.chat, a.messageId)),
  T("tg_save_draft", "Save a draft in a chat (visible in all your clients).", obj({ chat: CHAT, text: S("string"), replyTo: S("number") }, ["chat", "text"]), (a) => tg.saveDraft(a.chat, a.text, a), true),
  T("tg_clear_draft", "Clear the draft of a chat.", obj({ chat: CHAT }, ["chat"]), (a) => tg.clearDraft(a.chat), true),
  T("tg_list_drafts", "All unsent drafts across chats.", obj({}), () => tg.listDrafts()),
  T("tg_search_counters", "How many photos/videos/documents/links/music/voice/gifs/geo/contacts/round videos/pinned a chat has.", obj({ chat: CHAT }, ["chat"]), (a) => tg.searchCounters(a.chat)),
  T("tg_messages_around_date", "Jump to a date: messages sent just before the given ISO date.", obj({ chat: CHAT, date: S("string"), limit: S("number") }, ["chat", "date"]), (a) => tg.messagesAroundDate(a.chat, a.date, { limit: a.limit || 20 })),
  T("tg_unread_mentions", "Unread @mentions of you in a chat.", obj({ chat: CHAT, limit: S("number") }, ["chat"]), (a) => tg.unreadMentions(a.chat, a)),
  T("tg_unread_reactions", "Messages with unread reactions to you in a chat.", obj({ chat: CHAT, limit: S("number") }, ["chat"]), (a) => tg.unreadReactions(a.chat, a)),
  T("tg_read_mentions_reactions", "Clear unread mentions and reactions counters in a chat.", obj({ chat: CHAT }, ["chat"]), (a) => tg.readMentionsAndReactions(a.chat), true),
  T("tg_mark_unread", "Mark a chat as unread (or remove the unread mark with unread:false).", obj({ chat: CHAT, unread: S("boolean") }, ["chat"]), (a) => tg.markUnread(a.chat, { unread: a.unread !== false }), true),
  T("tg_poll_results", "Current results of a poll message.", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.pollResults(a.chat, a.messageId)),
  T("tg_poll_votes", "Who voted for what in a public poll.", obj({ chat: CHAT, messageId: S("number"), optionIndex: S("number"), limit: S("number") }, ["chat", "messageId"]), (a) => tg.pollVotes(a.chat, a.messageId, a)),
  T("tg_retract_vote", "Retract your vote in a poll.", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.retractVote(a.chat, a.messageId), true),
  T("tg_close_poll", "Close (stop) a poll you created.", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.closePoll(a.chat, a.messageId), true),
  T("tg_get_buttons", "List the inline/keyboard buttons of a (bot) message with row/col/text/data/url.", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.getButtons(a.chat, a.messageId)),
  T("tg_click_button", "Press an inline button of a bot message by row/col, by text, or by callback data.", obj({ chat: CHAT, messageId: S("number"), row: S("number"), col: S("number"), text: S("string"), data: S("string") }, ["chat", "messageId"]), (a) => tg.clickButton(a.chat, a.messageId, a), true),
  T("tg_bot_info", "Description and command list of a bot.", obj({ bot: CHAT }, ["bot"]), (a) => tg.botInfo(a.bot)),
  T("tg_start_bot", "Send /start to a bot (optionally with a deep-link parameter).", obj({ bot: CHAT, param: S("string") }, ["bot"]), (a) => tg.startBot(a.bot, a), true),
  T("tg_inline_query", "Query an inline bot (e.g. @gif, @pic, @vid) and get result ids.", obj({ bot: CHAT, query: S("string"), chat: CHAT, offset: S("string") }, ["bot", "query"]), (a) => tg.inlineQuery(a.bot, a.query, { chat: a.chat || "me", offset: a.offset || "" })),
  T("tg_send_inline_result", "Send one result of a previous tg_inline_query to a chat.", obj({ chat: CHAT, queryId: S("string"), resultId: S("string"), replyTo: S("number"), silent: S("boolean") }, ["chat", "queryId", "resultId"]), (a) => tg.sendInlineResult(a.chat, a.queryId, a.resultId, a), true),
  T("tg_message_views", "View/forward/reply counts of channel posts.", obj({ chat: CHAT, ids: ARR("number") }, ["chat", "ids"]), (a) => tg.messageViews(a.chat, a.ids)),
  T("tg_available_reactions", "Reactions allowed globally (no chat) or in a specific chat.", obj({ chat: CHAT }), (a) => tg.availableReactions(a.chat || null)),
  T("tg_recent_reactions", "Your recently used (or top) reactions.", obj({ top: S("boolean"), limit: S("number") }), (a) => tg.recentReactions(a)),
  T("tg_saved_dialogs", "Saved Messages sub-chats (grouped by original sender).", obj({ limit: S("number") }), (a) => tg.savedDialogs(a)),
  T("tg_saved_history", "Saved Messages that were forwarded from a specific chat/user.", obj({ chat: CHAT, limit: S("number") }, ["chat"]), (a) => tg.savedHistory(a.chat, a)),
  T("tg_saved_tags", "Your Saved Messages reaction tags.", obj({}), () => tg.savedTags()),
  T("tg_download_all_media", "Download the latest N media of a type from a chat into a folder.", obj({ chat: CHAT, filter: S("string", { description: "photos|videos|documents|voice|music|gifs|photo_video" }), limit: S("number"), outDir: S("string") }, ["chat"]), (a) => tg.downloadAllMedia(a.chat, { filter: a.filter || "photos", limit: a.limit || 20, outDir: a.outDir || DEFAULT_OUT })),
];
