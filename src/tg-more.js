// Power-user reads and small helpers to round out the toolset.
import { Api, utils } from "telegram";
import bigInt from "big-integer";
import { serializeEntity, serializeMessage } from "./tg.js";
import { S, obj, ARR, CHAT, iso, str, clean } from "./tooldef.js";

export const methods = {
  async historyContext(ref, messageId, { radius = 5 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const before = await c.getMessages(e, { offsetId: Number(messageId) + 1, limit: radius + 1 });
    const after = await c.getMessages(e, { minId: Number(messageId) - 1, limit: radius, reverse: true });
    const all = new Map();
    for (const m of [...before, ...after]) all.set(m.id, m);
    const list = [...all.values()].map((m) => serializeMessage(m)).sort((a, b) => a.id - b.id);
    return { chat: serializeEntity(e), around: Number(messageId), count: list.length, messages: list };
  },

  async chatPermissions(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const rightsOf = (r) => {
      if (!r) return undefined;
      const out = {};
      for (const k of Object.keys(r)) if (r[k] === true && !["flags", "className", "classType", "CONSTRUCTOR_ID", "SUBCLASS_OF_ID"].includes(k)) out[k] = true;
      return out;
    };
    if (e instanceof Api.Channel) {
      const f = await c.invoke(new Api.channels.GetFullChannel({ channel: e }));
      return clean({ chat: serializeEntity(e), defaultBannedRights: rightsOf(e.defaultBannedRights), slowmodeSeconds: f.fullChat.slowmodeSeconds, joinToSend: !!e.joinToSend, joinRequest: !!e.joinRequest });
    }
    if (e instanceof Api.Chat) return clean({ chat: serializeEntity(e), defaultBannedRights: rightsOf(e.defaultBannedRights) });
    return { note: "Permissions apply to groups/channels only." };
  },

  async lastSeen(userRef) {
    const c = await this.ensureAuthorized();
    const u = await this.resolve(userRef);
    if (!(u instanceof Api.User)) throw new Error("Not a user");
    const s = u.status;
    return clean({ user: serializeEntity(u), status: s?.className?.replace(/^UserStatus/, "") || "unknown", wasOnline: s?.wasOnline ? iso(s.wasOnline) : undefined, online: s instanceof Api.UserStatusOnline, expires: s?.expires ? iso(s.expires) : undefined });
  },

  async scheduledCount(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetScheduledHistory({ peer: e, hash: bigInt.zero }));
    return { chat: serializeEntity(e), scheduled: (r.messages || []).length };
  },

  async pinMultiple(ref, ids, { notify = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const done = [];
    for (const id of ids) {
      await c.pinMessage(e, Number(id), { notify });
      done.push(Number(id));
    }
    return { ok: true, pinned: done };
  },

  async searchHashtag(tag, { limit = 30 } = {}) {
    const t = tag.startsWith("#") ? tag : "#" + tag;
    return this.searchGlobal(t, { limit });
  },

  async nearby(lat, long, { limit = 30 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.contacts.GetLocated({ geoPoint: new Api.InputGeoPoint({ lat: Number(lat), long: Number(long) }) }));
    const m = new Map((r.users || []).map((u) => [str(utils.getPeerId(u)), u]));
    for (const ch of r.chats || []) m.set(str(utils.getPeerId(ch)), ch);
    const upd = (r.updates || []).find((u) => u.peers);
    const peers = upd?.peers || [];
    return { count: peers.length, nearby: peers.map((p) => ({ peerId: str(utils.getPeerId(p.peer)), name: (m.get(str(utils.getPeerId(p.peer))) && utils.getDisplayName(m.get(str(utils.getPeerId(p.peer))))) || undefined, distance: p.distance })) };
  },

  async languages() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.langpack.GetLanguages({ langPack: "tdesktop" }));
    return { count: r.length, languages: r.map((l) => ({ code: l.langCode, name: l.name, nativeName: l.nativeName, official: !!l.official, rtl: !!l.rtl })) };
  },

  async nearestDc() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.help.GetNearestDc());
    return { country: r.country, thisDc: r.thisDc, nearestDc: r.nearestDc };
  },

  async reactionsSummary(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    if (!m) throw new Error("Message not found");
    const results = m.reactions?.results || [];
    return { messageId: m.id, total: results.reduce((a, r) => a + r.count, 0), reactions: results.map((r) => ({ emoji: r.reaction?.emoticon ?? `custom:${r.reaction?.documentId}`, count: r.count, mine: r.chosenOrder != null })) };
  },

  async searchStickersGlobal(query, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.SearchStickers({ q: query, emojis: false, offset: 0, limit, hash: bigInt.zero, lang_code: ["en"] }));
    return { count: (r.stickers || r.documents || []).length, note: r.className };
  },

  async emojiKeywords(langCode = "en") {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetEmojiKeywords({ langCode }));
    return { langCode, version: r.version, count: (r.keywords || []).length, sample: (r.keywords || []).slice(0, 20).map((k) => ({ keyword: k.keyword, emoticons: k.emoticons })) };
  },

  async memberCount(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (e instanceof Api.Channel) {
      const f = await c.invoke(new Api.channels.GetFullChannel({ channel: e }));
      return { chat: serializeEntity(e), members: f.fullChat.participantsCount, online: f.fullChat.onlineCount };
    }
    if (e instanceof Api.Chat) return { chat: serializeEntity(e), members: e.participantsCount };
    return { note: "Not a group/channel" };
  },

  async isOnline(userRef) {
    const r = await this.lastSeen(userRef);
    return { user: r.user?.title, online: r.online === true, status: r.status, wasOnline: r.wasOnline };
  },

  async defaultTagReactions() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetDefaultTagReactions({ hash: bigInt.zero }));
    return { reactions: (r.reactions || []).map((x) => x.emoticon ?? `custom:${x.documentId}`) };
  },

  async supportInfo() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.help.GetSupport());
    return { supportUser: serializeEntity(r.user), phone: r.phoneNumber };
  },

  async forwardToSaved(fromRef, ids) {
    return this.forwardMessages(fromRef, ids, "me", {});
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_history_context", "Messages surrounding a specific message id (radius before and after) — see the conversation around a quote.", obj({ chat: CHAT, messageId: S("number"), radius: S("number") }, ["chat", "messageId"]), (a) => tg.historyContext(a.chat, a.messageId, a)),
  T("tg_chat_permissions", "Default member permissions (banned rights), slowmode and join settings of a group/channel.", obj({ chat: CHAT }, ["chat"]), (a) => tg.chatPermissions(a.chat)),
  T("tg_last_seen", "A user's online status and last-seen time.", obj({ user: CHAT }, ["user"]), (a) => tg.lastSeen(a.user)),
  T("tg_is_online", "Quick check whether a user is online right now.", obj({ user: CHAT }, ["user"]), (a) => tg.isOnline(a.user)),
  T("tg_scheduled_count", "How many scheduled messages a chat has.", obj({ chat: CHAT }, ["chat"]), (a) => tg.scheduledCount(a.chat)),
  T("tg_pin_multiple", "Pin several messages at once.", obj({ chat: CHAT, ids: ARR("number"), notify: S("boolean") }, ["chat", "ids"]), (a) => tg.pinMultiple(a.chat, a.ids, a), true),
  T("tg_search_hashtag", "Search a #hashtag across your chats.", obj({ tag: S("string"), limit: S("number") }, ["tag"]), (a) => tg.searchHashtag(a.tag, a)),
  T("tg_nearby", "People and groups near a lat/long (People Nearby).", obj({ lat: S("number"), long: S("number"), limit: S("number") }, ["lat", "long"]), (a) => tg.nearby(a.lat, a.long, a)),
  T("tg_languages", "Available Telegram interface languages.", obj({}), () => tg.languages()),
  T("tg_nearest_dc", "Your country and nearest Telegram data center.", obj({}), () => tg.nearestDc()),
  T("tg_reactions_summary", "Reaction counts on a message (and which are yours).", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.reactionsSummary(a.chat, a.messageId)),
  T("tg_emoji_keywords", "Emoji search keywords for a language (emoji ↔ words).", obj({ langCode: S("string") }), (a) => tg.emojiKeywords(a.langCode || "en")),
  T("tg_member_count", "Member (and online) count of a group/channel.", obj({ chat: CHAT }, ["chat"]), (a) => tg.memberCount(a.chat)),
  T("tg_default_reactions", "Default reaction tags suggested for Saved Messages.", obj({}), () => tg.defaultTagReactions()),
  T("tg_support_info", "Telegram's official support account.", obj({}), () => tg.supportInfo()),
  T("tg_forward_to_saved", "Quickly forward messages from a chat to your Saved Messages.", obj({ fromChat: CHAT, ids: ARR("number") }, ["fromChat", "ids"]), (a) => tg.forwardToSaved(a.fromChat, a.ids), true),
];
