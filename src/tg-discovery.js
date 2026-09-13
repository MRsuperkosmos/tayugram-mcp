// Stickers, GIFs, emoji, stories, and misc discovery/utility endpoints.
import { Api, utils } from "telegram";
import bigInt from "big-integer";
import { serializeEntity, describeMedia } from "./tg.js";
import { S, obj, ARR, CHAT, iso, str, clean } from "./tooldef.js";

function stickerSetBrief(s) {
  return clean({ id: str(s.id), title: s.title, shortName: s.shortName, count: s.count, animated: !!s.animated, videos: !!s.videos, emojis: !!s.emojis, official: !!s.official, installed: !!s.installedDate });
}
function docInfo(d) {
  const out = { id: str(d.id), mime: d.mimeType, size: Number(d.size || 0) };
  for (const a of d.attributes || []) {
    if (a instanceof Api.DocumentAttributeSticker) out.emoji = a.alt;
    if (a instanceof Api.DocumentAttributeFilename) out.fileName = a.fileName;
  }
  return out;
}

export const methods = {
  async stickersByEmoji(emoji) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetStickers({ emoticon: emoji, hash: bigInt.zero }));
    return { emoji, count: (r.stickers || []).length, stickers: (r.stickers || []).map(docInfo) };
  },
  async allStickerSets() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetAllStickers({ hash: bigInt.zero }));
    return { count: (r.sets || []).length, sets: (r.sets || []).map(stickerSetBrief) };
  },
  async searchStickerSets(query, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.SearchStickerSets({ q: query, hash: bigInt.zero }));
    return { count: (r.sets || []).length, sets: (r.sets || []).slice(0, limit).map((x) => stickerSetBrief(x.set || x)) };
  },
  async featuredStickers() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetFeaturedStickers({ hash: bigInt.zero }));
    return { count: (r.sets || []).length, sets: (r.sets || []).map((x) => stickerSetBrief(x.set || x)) };
  },
  async recentStickers() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetRecentStickers({ hash: bigInt.zero }));
    return { count: (r.stickers || []).length, stickers: (r.stickers || []).map(docInfo) };
  },
  async favedStickers() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetFavedStickers({ hash: bigInt.zero }));
    return { count: (r.stickers || []).length, stickers: (r.stickers || []).map(docInfo) };
  },
  async archivedStickers() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetArchivedStickers({ offsetId: bigInt.zero, limit: 50 }));
    return { count: (r.sets || []).length, sets: (r.sets || []).map((x) => stickerSetBrief(x.set || x)) };
  },
  async installStickerSet(shortName, { uninstall = false } = {}) {
    const c = await this.ensureAuthorized();
    const set = new Api.InputStickerSetShortName({ shortName });
    if (uninstall) { await c.invoke(new Api.messages.UninstallStickerSet({ stickerset: set })); return { ok: true, installed: false }; }
    await c.invoke(new Api.messages.InstallStickerSet({ stickerset: set, archived: false }));
    return { ok: true, installed: true };
  },
  async savedGifs() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetSavedGifs({ hash: bigInt.zero }));
    return { count: (r.gifs || []).length, gifs: (r.gifs || []).map(docInfo) };
  },
  async faveSticker(chatRef, messageId, { unfave = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(chatRef);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    const d = m?.media?.document;
    if (!d) throw new Error("Message has no sticker/document");
    await c.invoke(new Api.messages.FaveSticker({ id: new Api.InputDocument({ id: d.id, accessHash: d.accessHash, fileReference: d.fileReference }), unfave }));
    return { ok: true, faved: !unfave };
  },

  // ---- stories ----
  async peerStories(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.stories.GetPeerStories({ peer: e }));
    const s = r.stories;
    return { chat: serializeEntity(e), count: (s?.stories || []).length, stories: (s?.stories || []).map((x) => clean({ id: x.id, date: iso(x.date), expire: iso(x.expireDate), caption: x.caption, pinned: !!x.pinned, public: !!x.public, media: describeMedia(x.media) || undefined, views: x.views?.viewsCount })) };
  },
  async allStories() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.stories.GetAllStories({}));
    const m = new Map((r.users || []).map((u) => [str(utils.getPeerId(u)), u]));
    for (const ch of r.chats || []) m.set(str(utils.getPeerId(ch)), ch);
    return { count: (r.peerStories || []).length, peers: (r.peerStories || []).map((p) => ({ peerId: str(utils.getPeerId(p.peer)), name: (m.get(str(utils.getPeerId(p.peer))) && utils.getDisplayName(m.get(str(utils.getPeerId(p.peer))))) || undefined, storiesCount: (p.stories || []).length })) };
  },
  async storiesById(ref, ids) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.stories.GetStoriesByID({ peer: e, id: ids.map(Number) }));
    return { count: (r.stories || []).length, stories: (r.stories || []).map((x) => clean({ id: x.id, date: iso(x.date), caption: x.caption, media: describeMedia(x.media) || undefined })) };
  },

  // ---- misc / utility ----
  async webpagePreview(text) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetWebPagePreview({ message: text }));
    const w = r.media?.webpage || r.webpage;
    if (!w || w instanceof Api.WebPageEmpty) return { hasPreview: false };
    return clean({ hasPreview: true, url: w.url, siteName: w.siteName, title: w.title, description: w.description, type: w.type, author: w.author });
  },
  async countriesList() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.help.GetCountriesList({ langCode: "en", hash: 0 }));
    return { count: (r.countries || []).length, countries: (r.countries || []).map((x) => ({ iso2: x.iso2, name: x.defaultName, code: (x.countryCodes || []).map((cc) => "+" + cc.countryCode).join(", ") })) };
  },
  async sponsoredMessages(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetSponsoredMessages({ peer: e }));
    if (r instanceof Api.messages.SponsoredMessagesEmpty) return { count: 0, messages: [] };
    return { count: (r.messages || []).length, messages: (r.messages || []).map((m) => clean({ text: m.message, sponsor: m.title, url: m.url, buttonText: m.buttonText })) };
  },
  async suggestedFolders() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetSuggestedDialogFilters());
    return { count: r.length, suggested: r.map((s) => ({ title: s.filter?.title?.text ?? s.filter?.title, description: s.description })) };
  },
  async dialogCount(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetPeerDialogs({ peers: [new Api.InputDialogPeer({ peer: await c.getInputEntity(e) })] }));
    const d = r.dialogs?.[0];
    return clean({ chat: serializeEntity(e), unreadCount: d?.unreadCount, unreadMentions: d?.unreadMentionsCount, unreadReactions: d?.unreadReactionsCount, topMessage: d?.topMessage, pinned: !!d?.pinned });
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_stickers_by_emoji", "Sticker suggestions for an emoji.", obj({ emoji: S("string") }, ["emoji"]), (a) => tg.stickersByEmoji(a.emoji)),
  T("tg_all_sticker_sets", "Your installed sticker sets.", obj({}), () => tg.allStickerSets()),
  T("tg_search_sticker_sets", "Search public sticker sets by name.", obj({ query: S("string"), limit: S("number") }, ["query"]), (a) => tg.searchStickerSets(a.query, a)),
  T("tg_featured_stickers", "Trending/featured sticker sets.", obj({}), () => tg.featuredStickers()),
  T("tg_recent_stickers", "Your recently used stickers.", obj({}), () => tg.recentStickers()),
  T("tg_faved_stickers", "Your favorite stickers.", obj({}), () => tg.favedStickers()),
  T("tg_archived_stickers", "Your archived sticker sets.", obj({}), () => tg.archivedStickers()),
  T("tg_install_sticker_set", "Install (or uninstall) a sticker set by short name.", obj({ shortName: S("string"), uninstall: S("boolean") }, ["shortName"]), (a) => tg.installStickerSet(a.shortName, a), true),
  T("tg_saved_gifs", "Your saved GIFs.", obj({}), () => tg.savedGifs()),
  T("tg_fave_sticker", "Add (or remove) the sticker in a message to your favorites.", obj({ chat: CHAT, messageId: S("number"), unfave: S("boolean") }, ["chat", "messageId"]), (a) => tg.faveSticker(a.chat, a.messageId, a), true),
  T("tg_peer_stories", "Active stories of a user/channel.", obj({ chat: CHAT }, ["chat"]), (a) => tg.peerStories(a.chat)),
  T("tg_all_stories", "Stories feed: peers that have active stories.", obj({}), () => tg.allStories()),
  T("tg_stories_by_id", "Specific stories of a peer by id.", obj({ chat: CHAT, ids: ARR("number") }, ["chat", "ids"]), (a) => tg.storiesById(a.chat, a.ids)),
  T("tg_webpage_preview", "Preview the link/web page that a text would generate.", obj({ text: S("string") }, ["text"]), (a) => tg.webpagePreview(a.text)),
  T("tg_countries_list", "Telegram's country + calling-code list.", obj({}), () => tg.countriesList()),
  T("tg_sponsored_messages", "Sponsored messages shown in a channel.", obj({ chat: CHAT }, ["chat"]), (a) => tg.sponsoredMessages(a.chat)),
  T("tg_suggested_folders", "Suggested chat folders Telegram offers.", obj({}), () => tg.suggestedFolders()),
  T("tg_dialog_counters", "Unread/mention/reaction counters and top message for a chat.", obj({ chat: CHAT }, ["chat"]), (a) => tg.dialogCount(a.chat)),
];
