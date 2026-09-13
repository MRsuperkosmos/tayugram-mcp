// Assorted higher-level Telegram helpers built on existing primitives.
import { Api, utils } from "telegram";
import bigInt from "big-integer";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { serializeEntity, serializeMessage } from "./tg.js";
import { S, obj, ARR, CHAT, str, clean } from "./tooldef.js";

const LOGS = () => {
  const c = path.join(os.homedir(), "Desktop", "телеграм чаты LOGS");
  return fs.existsSync(c) ? c : path.join(os.homedir(), "Downloads", "telegram-mcp");
};

export const methods = {
  parseMessageLink(link) {
    // t.me/c/<internalId>/<msgId>  or  t.me/<username>/<msgId>
    const priv = String(link).match(/t\.me\/c\/(\d+)\/(\d+)/);
    if (priv) return { chat: "-100" + priv[1], messageId: Number(priv[2]) };
    const pub = String(link).match(/t\.me\/([A-Za-z0-9_]+)\/(\d+)/);
    if (pub) return { chat: "@" + pub[1], messageId: Number(pub[2]) };
    throw new Error("Not a message link: " + link);
  },

  async messageByLink(link) {
    const { chat, messageId } = this.parseMessageLink(link);
    return this.getMessages(chat, [messageId]);
  },

  async copyMessages(fromRef, ids, toRef, { silent = false } = {}) {
    // Re-send content without the "forwarded from" header.
    return this.forwardMessages(fromRef, ids, toRef, { silent, dropAuthor: true });
  },

  async unpinAll(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.UnpinAllMessages({ peer: e }));
    return { ok: true, unpinnedAll: true };
  },

  async pinnedMessages(ref, { limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const msgs = await c.getMessages(e, { limit, filter: new Api.InputMessagesFilterPinned() });
    return { chat: serializeEntity(e), count: msgs.length, messages: msgs.map((m) => serializeMessage(m)).sort((a, b) => a.id - b.id) };
  },

  async exportChat(ref, { maxMessages = 20000, fileName = null } = {}) {
    const e = await this.resolve(ref);
    const dir = LOGS();
    fs.mkdirSync(dir, { recursive: true });
    const name = fileName || `chat_${str(utils.getPeerId(e))}.json`;
    const file = path.join(dir, name);
    return this.loadHistory(e, { maxMessages, saveTo: file });
  },

  async deleteMyMessages(ref, { limit = 100, contains = null } = {}) {
    // Deletes ONLY your own messages in a chat (never other people's), optionally
    // filtered by substring. Useful for cleaning up your own test posts.
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const me = await c.getMe();
    // Don't use the fromUser server filter: it doesn't work in Saved Messages
    // (self chat). Fetch and filter by sender id client-side instead.
    const msgs = await c.getMessages(e, { limit });
    let mine = msgs.filter((m) => (m.out || m.senderId?.toString() === me.id.toString()));
    if (contains) mine = mine.filter((m) => (m.message || "").includes(contains));
    const ids = mine.map((m) => m.id);
    if (ids.length) await c.deleteMessages(e, ids, { revoke: true });
    return { ok: true, deleted: ids.length, ids };
  },

  async forwardAlbum(fromRef, ids, toRef, { silent = false } = {}) {
    return this.forwardMessages(fromRef, ids, toRef, { silent });
  },

  async getMe2() {
    const c = await this.ensureAuthorized();
    const me = await c.getMe();
    return serializeEntity(me, { full: true });
  },

  async resolveIds(refs) {
    const out = {};
    for (const r of refs) {
      try {
        const e = await this.resolve(r);
        out[r] = str(utils.getPeerId(e));
      } catch (err) {
        out[r] = null;
      }
    }
    return { ids: out };
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_message_by_link", "Fetch a message from a t.me link (public or private t.me/c/…).", obj({ link: S("string") }, ["link"]), (a) => tg.messageByLink(a.link)),
  T("tg_copy_messages", "Copy messages to another chat without the 'forwarded from' header.", obj({ fromChat: CHAT, ids: ARR("number"), toChat: CHAT, silent: S("boolean") }, ["fromChat", "ids", "toChat"]), (a) => tg.copyMessages(a.fromChat, a.ids, a.toChat, a), true),
  T("tg_unpin_all", "Unpin all pinned messages in a chat.", obj({ chat: CHAT }, ["chat"]), (a) => tg.unpinAll(a.chat), true),
  T("tg_pinned_messages", "List the pinned messages of a chat.", obj({ chat: CHAT, limit: S("number") }, ["chat"]), (a) => tg.pinnedMessages(a.chat, a)),
  T("tg_export_chat", "Export a chat's full history to a JSON file in your Telegram LOGS folder.", obj({ chat: CHAT, maxMessages: S("number"), fileName: S("string") }, ["chat"]), (a) => tg.exportChat(a.chat, a)),
  T("tg_delete_my_messages", "Delete ONLY your own messages in a chat (optionally only those containing a substring). Never touches other people's messages.", obj({ chat: CHAT, limit: S("number"), contains: S("string") }, ["chat"]), (a) => tg.deleteMyMessages(a.chat, a), true),
  T("tg_resolve_ids", "Resolve several chat references to numeric peer ids.", obj({ refs: ARR("string") }, ["refs"]), (a) => tg.resolveIds(a.refs)),
];
