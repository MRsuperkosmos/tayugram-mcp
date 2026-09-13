// Chat folders (dialog filters) and their contents. Folders are organizational
// and fully reversible; nothing here deletes chats or leaves them.
import { Api, utils } from "telegram";
import { serializeEntity } from "./tg.js";
import { S, obj, ARR, CHAT, str, clean } from "./tooldef.js";

async function loadFilters(c) {
  const r = await c.invoke(new Api.messages.GetDialogFilters());
  return (r.filters || r).filter((f) => f.id !== undefined && !(f instanceof Api.DialogFilterDefault));
}

export const methods = {
  async folderContents(id) {
    const c = await this.ensureAuthorized();
    const f = (await loadFilters(c)).find((x) => x.id === Number(id));
    if (!f) throw new Error("Folder not found: " + id);
    const resolve = async (peers) => {
      const out = [];
      for (const p of peers || []) {
        try { out.push(serializeEntity(await c.getEntity(p))); } catch { out.push({ raw: p.className }); }
      }
      return out;
    };
    return clean({ id: f.id, title: f.title?.text ?? f.title, emoticon: f.emoticon, include: await resolve(f.includePeers), exclude: await resolve(f.excludePeers), pinned: await resolve(f.pinnedPeers), flags: clean({ contacts: !!f.contacts, nonContacts: !!f.nonContacts, groups: !!f.groups, broadcasts: !!f.broadcasts, bots: !!f.bots, excludeMuted: !!f.excludeMuted, excludeRead: !!f.excludeRead, excludeArchived: !!f.excludeArchived }) });
  },

  async createFolder(title, { include = [], exclude = [], contacts = false, nonContacts = false, groups = false, broadcasts = false, bots = false, excludeMuted = false, excludeRead = false, excludeArchived = false, emoticon = null } = {}) {
    const c = await this.ensureAuthorized();
    const existing = await loadFilters(c);
    const id = Math.max(1, ...existing.map((f) => f.id)) + 1;
    const inc = [];
    for (const r of include) inc.push(await c.getInputEntity(await this.resolve(r)));
    const exc = [];
    for (const r of exclude) exc.push(await c.getInputEntity(await this.resolve(r)));
    const filter = new Api.DialogFilter({ id, title: new Api.TextWithEntities({ text: title, entities: [] }), pinnedPeers: [], includePeers: inc, excludePeers: exc, contacts, nonContacts, groups, broadcasts, bots, excludeMuted, excludeRead, excludeArchived, emoticon: emoticon || undefined });
    await c.invoke(new Api.messages.UpdateDialogFilter({ id, filter }));
    return { ok: true, id, title };
  },

  async deleteFolder(id) {
    const c = await this.ensureAuthorized();
    await c.invoke(new Api.messages.UpdateDialogFilter({ id: Number(id) })); // no filter = delete
    return { ok: true, deletedFolder: Number(id), note: "Only the folder was removed; chats are untouched." };
  },

  async addToFolder(id, chatRefs, { toExclude = false } = {}) {
    const c = await this.ensureAuthorized();
    const f = (await loadFilters(c)).find((x) => x.id === Number(id));
    if (!f) throw new Error("Folder not found: " + id);
    const key = toExclude ? "excludePeers" : "includePeers";
    const peers = [...(f[key] || [])];
    for (const r of chatRefs) peers.push(await c.getInputEntity(await this.resolve(r)));
    f[key] = peers;
    await c.invoke(new Api.messages.UpdateDialogFilter({ id: f.id, filter: f }));
    return { ok: true, id: f.id, [key]: peers.length };
  },

  async reorderFolders(order) {
    const c = await this.ensureAuthorized();
    await c.invoke(new Api.messages.UpdateDialogFiltersOrder({ order: order.map(Number) }));
    return { ok: true, order };
  },

  async recentLocations(ref, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetRecentLocations({ peer: e, limit, hash: 0 }));
    return { count: (r.messages || []).length, locations: (r.messages || []).filter((m) => m.media?.geo).map((m) => ({ id: m.id, date: m.date, lat: m.media.geo.lat, long: m.media.geo.long })) };
  },

  async outboxReadDate(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetOutboxReadDate({ peer: e, msgId: Number(messageId) }));
    return { readAt: r.date ? new Date(r.date * 1000).toISOString() : null };
  },

  async canEditMessage(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    try {
      const r = await c.invoke(new Api.messages.GetMessageEditData({ peer: e, id: Number(messageId) }));
      return { editable: true, caption: !!r.caption };
    } catch (err) {
      return { editable: false, reason: err.errorMessage || err.message };
    }
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_folder_contents", "The chats included/excluded/pinned in a folder and its filter flags.", obj({ id: S("number") }, ["id"]), (a) => tg.folderContents(a.id)),
  T("tg_create_folder", "Create a chat folder with optional included/excluded chats and type flags.", obj({ title: S("string"), include: ARR("string"), exclude: ARR("string"), contacts: S("boolean"), nonContacts: S("boolean"), groups: S("boolean"), broadcasts: S("boolean"), bots: S("boolean"), excludeMuted: S("boolean"), excludeRead: S("boolean"), excludeArchived: S("boolean"), emoticon: S("string") }, ["title"]), (a) => tg.createFolder(a.title, a), true),
  T("tg_delete_folder", "Delete a chat folder (chats are not affected).", obj({ id: S("number") }, ["id"]), (a) => tg.deleteFolder(a.id), true),
  T("tg_folder_add_chats", "Add chats to a folder's include (or exclude) list.", obj({ id: S("number"), chats: ARR("string"), toExclude: S("boolean") }, ["id", "chats"]), (a) => tg.addToFolder(a.id, a.chats, a), true),
  T("tg_reorder_folders", "Reorder folders by their id order.", obj({ order: ARR("number") }, ["order"]), (a) => tg.reorderFolders(a.order), true),
  T("tg_recent_locations", "Recently shared live/static locations in a chat.", obj({ chat: CHAT, limit: S("number") }, ["chat"]), (a) => tg.recentLocations(a.chat, a)),
  T("tg_outbox_read_date", "When your outgoing message was read (private chats, if visible).", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.outboxReadDate(a.chat, a.messageId)),
  T("tg_can_edit_message", "Whether a message can still be edited.", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.canEditMessage(a.chat, a.messageId)),
];
