// Tool registry shared by the MCP server and the CLI.
// Naming: tg_*  = live Telegram account (MTProto);  ayu_* = AyuGram on disk / app.
// Mutating tg_* calls go through the rate-limited queue.

import { TgClient, rpcMessage } from "./tg.js";
import { Ayu } from "./ayu.js";
import { RateLimitedQueue } from "./queue.js";
import { getCredentials, writeConfig, pacing } from "./config.js";
import { S, obj, CHAT, DEFAULT_OUT } from "./tooldef.js";
import * as Messages from "./tg-messages.js";
import * as Chats from "./tg-chats.js";
import * as Contacts from "./tg-contacts.js";
import * as Account from "./tg-account.js";
import * as Discovery from "./tg-discovery.js";
import * as Folders from "./tg-folders.js";
import * as Stats from "./tg-stats.js";
import * as Extra from "./tg-extra.js";
import * as More from "./tg-more.js";
import * as AyuExtra from "./ayu-extra.js";
import * as Power from "./ayu-power.js";
import * as Rich from "./tg-rich.js";

const MIXINS = [Messages, Chats, Contacts, Account, Discovery, Folders, Stats, Extra, More, AyuExtra, Power, Rich];
for (const m of MIXINS) Object.assign(TgClient.prototype, m.methods);

export const tg = new TgClient();
export const ayu = new Ayu();
export const queue = new RateLimitedQueue(pacing());

export const tools = [
  // ---------- setup / auth ----------
  {
    name: "tg_status",
    description: "Connection and login state: credentials configured?, session present?, authorized?, who am I, pending login stage. Call this first.",
    inputSchema: obj({}),
    run: () => tg.status(),
  },
  {
    name: "tg_configure",
    description: "Store Telegram API credentials (api_id + api_hash from https://my.telegram.org → API development tools) and optionally the AyuGram folder. Saved to ~/.telegram-mcp/config.json (override the folder with TG_DATA_DIR).",
    inputSchema: obj({ apiId: S("number"), apiHash: S("string"), ayugramDir: S("string", { description: "folder containing AyuGram.exe and tdata/" }) }),
    run: (a) => {
      const patch = {};
      if (a.apiId) patch.apiId = Number(a.apiId);
      if (a.apiHash) patch.apiHash = String(a.apiHash).trim();
      if (a.ayugramDir) patch.ayugramDir = a.ayugramDir;
      writeConfig(patch);
      tg.client = null;
      ayu.dir = null;
      return { ok: true, credentialsConfigured: getCredentials().configured, ayugramDir: a.ayugramDir || undefined };
    },
  },
  {
    name: "tg_login_start",
    description: "Start logging in with a phone number (international format, e.g. +31612345678). Telegram sends a code to your other logged-in app (AyuGram) or by SMS. Then call tg_login_code.",
    inputSchema: obj({ phone: S("string"), forceSMS: S("boolean") }, ["phone"]),
    run: (a) => tg.loginStart(a.phone, { forceSMS: !!a.forceSMS }),
  },
  {
    name: "tg_login_code",
    description: "Submit the login code Telegram sent. If the account has two-step verification you will be asked for the password next (tg_login_password).",
    inputSchema: obj({ code: S("string") }, ["code"]),
    run: (a) => tg.loginCode(a.code),
  },
  {
    name: "tg_login_password",
    description: "Submit the two-step verification (cloud) password to finish login.",
    inputSchema: obj({ password: S("string") }, ["password"]),
    run: (a) => tg.loginPassword(a.password),
  },
  { name: "tg_list_accounts", description: "Accounts configured in this MCP (sessions are stored per account) and which one is active.", inputSchema: obj({}), run: () => tg.listAccounts() },
  { name: "tg_use_account", description: "Switch the active account by user id (see tg_list_accounts). Nothing is logged out.", inputSchema: obj({ userId: S("string") }, ["userId"]), run: (a) => tg.useAccount(a.userId) },

  // ---------- reads ----------
  { name: "tg_whoami", description: "The logged-in account (id, name, username, phone, premium).", inputSchema: obj({}), run: () => tg.whoami() },
  {
    name: "tg_list_dialogs",
    description: "List chats (dialogs) like the sidebar: id, title, kind (user/bot/group/supergroup/channel), unread counts, pinned/archived/muted, last message preview.",
    inputSchema: obj({ limit: S("number", { description: "default 50" }), unreadOnly: S("boolean"), kind: S("string", { description: "user|bot|group|supergroup|channel" }), archived: S("boolean"), query: S("string", { description: "filter by title/username substring" }) }),
    run: (a) => tg.listDialogs({ limit: a.limit || 50, unreadOnly: !!a.unreadOnly, kind: a.kind || null, archived: a.archived ?? null, query: a.query || null }),
  },
  { name: "tg_list_unread", description: "Chats with unread messages or mentions, most recent first.", inputSchema: obj({ limit: S("number") }), run: (a) => tg.listUnread({ limit: a.limit || 100 }) },
  {
    name: "tg_find_chat",
    description: "Find a chat/user by partial title or username: first among your dialogs, then via Telegram global search.",
    inputSchema: obj({ query: S("string"), limit: S("number") }, ["query"]),
    run: (a) => tg.findChat(a.query, { limit: a.limit || 10 }),
  },
  { name: "tg_get_chat", description: "Full info about a chat or user: bio/about, member count, username, pinned message id, invite link, last seen…", inputSchema: obj({ chat: CHAT }, ["chat"]), run: (a) => tg.chatInfo(a.chat) },
  {
    name: "tg_read_messages",
    description: "Read recent messages of a chat (oldest→newest). Each: id, date, sender, text, media summary, reply/forward info, reactions, views. Supports paging (offsetId), text search inside the chat, sender filter, media filters and forum topics (replyTo=topic id).",
    inputSchema: obj(
      {
        chat: CHAT,
        limit: S("number", { description: "default 30, max ~100 per call" }),
        offsetId: S("number", { description: "return messages older than this id (paging)" }),
        minId: S("number"),
        maxId: S("number"),
        search: S("string", { description: "server-side text search within the chat" }),
        fromUser: S("string", { description: "only messages from this user (ref)" }),
        filter: S("string", { description: "photos|videos|documents|links|voice|music|gifs|pinned|photo_video" }),
        replyTo: S("number", { description: "forum topic id / thread root message id" }),
        full: S("boolean", { description: "include formatting entities" }),
      },
      ["chat"]
    ),
    run: (a) => tg.readMessages(a.chat, { limit: a.limit || 30, offsetId: a.offsetId || 0, minId: a.minId || 0, maxId: a.maxId || 0, search: a.search || null, fromUser: a.fromUser || null, filter: a.filter || null, replyTo: a.replyTo || null, full: !!a.full }),
  },
  { name: "tg_get_messages", description: "Fetch specific messages by id (with formatting entities).", inputSchema: obj({ chat: CHAT, ids: S("array", { items: { type: "number" } }) }, ["chat", "ids"]), run: (a) => tg.getMessages(a.chat, a.ids) },
  {
    name: "tg_load_history",
    description: "Download a chat's full history (up to maxMessages, default 5000) oldest→newest. Pass saveTo to write the JSON dump to a file; inline result is capped to the newest 500. Heavier read.",
    inputSchema: obj({ chat: CHAT, maxMessages: S("number"), minId: S("number", { description: "only messages newer than this id (incremental export)" }), saveTo: S("string", { description: "file path for the JSON dump" }) }, ["chat"]),
    run: (a) => tg.loadHistory(a.chat, { maxMessages: a.maxMessages || 5000, minId: a.minId || 0, saveTo: a.saveTo || null }),
  },
  { name: "tg_search_global", description: "Search text across ALL your chats (Telegram server-side search).", inputSchema: obj({ query: S("string"), limit: S("number") }, ["query"]), run: (a) => tg.searchGlobal(a.query, { limit: a.limit || 20 }) },
  { name: "tg_list_contacts", description: "Your contact list (id, name, username, phone, last seen).", inputSchema: obj({}), run: () => tg.listContacts() },
  { name: "tg_list_members", description: "Members of a group/supergroup/channel (admins only for big channels). Optional name search.", inputSchema: obj({ chat: CHAT, limit: S("number"), search: S("string") }, ["chat"]), run: (a) => tg.listMembers(a.chat, { limit: a.limit || 100, search: a.search || "" }) },
  { name: "tg_list_folders", description: "Your chat folders (dialog filters) with ids and titles.", inputSchema: obj({}), run: () => tg.listFolders() },
  {
    name: "tg_download_media",
    description: "Download the media (photo/video/document/voice/sticker) of a message to a folder. Returns the saved path.",
    inputSchema: obj({ chat: CHAT, messageId: S("number"), outDir: S("string", { description: "default ~/Downloads/telegram-mcp" }), fileName: S("string") }, ["chat", "messageId"]),
    run: (a) => tg.downloadMedia(a.chat, a.messageId, { outDir: a.outDir || DEFAULT_OUT, fileName: a.fileName || null }),
  },
  { name: "tg_download_profile_photo", description: "Save a user's/chat's profile photo to a folder.", inputSchema: obj({ chat: CHAT, outDir: S("string") }, ["chat"]), run: (a) => tg.downloadProfilePhoto(a.chat, { outDir: a.outDir || DEFAULT_OUT }) },

  // ---------- writes (queued) ----------
  {
    name: "tg_send_message",
    description: "Send a text message. Optional reply, parse mode (md|html), silent, scheduled send (ISO time), link preview toggle.",
    inputSchema: obj({ chat: CHAT, text: S("string"), replyTo: S("number"), topicId: S("number", { description: "forum topic id" }), parseMode: S("string", { description: "md or html" }), silent: S("boolean"), scheduleAt: S("string", { description: "ISO 8601 time to schedule" }), linkPreview: S("boolean"), noForwards: S("boolean", { description: "protect content from forwarding" }) }, ["chat", "text"]),
    mutating: true,
    run: (a) => tg.sendMessage(a.chat, a.text, { replyTo: a.replyTo || null, topicId: a.topicId || null, parseMode: a.parseMode || null, silent: !!a.silent, scheduleAt: a.scheduleAt || null, linkPreview: a.linkPreview !== false, noForwards: !!a.noForwards }),
  },
  {
    name: "tg_send_file",
    description: "Send a file from disk (photo/video auto-detected; asDocument to send as file; voice for a voice note from an .ogg/opus).",
    inputSchema: obj({ chat: CHAT, filePath: S("string"), caption: S("string"), replyTo: S("number"), asDocument: S("boolean"), voice: S("boolean"), silent: S("boolean"), parseMode: S("string") }, ["chat", "filePath"]),
    mutating: true,
    run: (a) => tg.sendFile(a.chat, a.filePath, { caption: a.caption || "", replyTo: a.replyTo || null, asDocument: !!a.asDocument, voice: !!a.voice, silent: !!a.silent, parseMode: a.parseMode || null }),
  },
  { name: "tg_edit_message", description: "Edit the text of your own message.", inputSchema: obj({ chat: CHAT, messageId: S("number"), text: S("string"), parseMode: S("string") }, ["chat", "messageId", "text"]), mutating: true, run: (a) => tg.editMessage(a.chat, a.messageId, a.text, { parseMode: a.parseMode || null }) },
  {
    name: "tg_delete_messages",
    description: "Delete messages by id. revoke=true (default) deletes for everyone where allowed; false deletes only for you.",
    inputSchema: obj({ chat: CHAT, ids: S("array", { items: { type: "number" } }), revoke: S("boolean") }, ["chat", "ids"]),
    mutating: true,
    run: (a) => tg.deleteMessages(a.chat, a.ids, { revoke: a.revoke !== false }),
  },
  { name: "tg_forward_messages", description: "Forward messages from one chat to another (dropAuthor hides the original sender).", inputSchema: obj({ fromChat: CHAT, ids: S("array", { items: { type: "number" } }), toChat: CHAT, silent: S("boolean"), dropAuthor: S("boolean") }, ["fromChat", "ids", "toChat"]), mutating: true, run: (a) => tg.forwardMessages(a.fromChat, a.ids, a.toChat, { silent: !!a.silent, dropAuthor: !!a.dropAuthor }) },
  { name: "tg_react", description: "React to a message with an emoji (e.g. 👍 ❤️ 🔥). Empty emoji removes your reaction.", inputSchema: obj({ chat: CHAT, messageId: S("number"), emoji: S("string"), big: S("boolean") }, ["chat", "messageId"]), mutating: true, run: (a) => tg.react(a.chat, a.messageId, a.emoji || "", { big: !!a.big }) },
  { name: "tg_pin_message", description: "Pin (or unpin with unpin:true) a message in a chat.", inputSchema: obj({ chat: CHAT, messageId: S("number"), notify: S("boolean"), unpin: S("boolean") }, ["chat", "messageId"]), mutating: true, run: (a) => tg.pin(a.chat, a.messageId, { notify: !!a.notify, unpin: !!a.unpin }) },
  { name: "tg_mark_read", description: "Mark a chat as read (all, or up to maxId). Note: AyuGram ghost mode does not apply here — this really sends read receipts.", inputSchema: obj({ chat: CHAT, maxId: S("number") }, ["chat"]), mutating: true, run: (a) => tg.markRead(a.chat, { maxId: a.maxId || null }) },
  { name: "tg_set_typing", description: "Show a typing/recording indicator in a chat for a few seconds.", inputSchema: obj({ chat: CHAT, action: S("string", { description: "typing|cancel|record_voice|upload_photo|upload_document" }) }, ["chat"]), mutating: true, run: (a) => tg.setTyping(a.chat, { action: a.action || "typing" }) },
  { name: "tg_mute_chat", description: "Mute a chat for N hours (default 8), forever, or unmute.", inputSchema: obj({ chat: CHAT, hours: S("number"), forever: S("boolean"), unmute: S("boolean") }, ["chat"]), mutating: true, run: (a) => tg.mute(a.chat, { hours: a.hours || null, forever: !!a.forever, unmute: !!a.unmute }) },
  { name: "tg_archive_chat", description: "Move a chat to the Archive (or back with unarchive:true).", inputSchema: obj({ chat: CHAT, unarchive: S("boolean") }, ["chat"]), mutating: true, run: (a) => tg.archive(a.chat, { unarchive: !!a.unarchive }) },
  { name: "tg_pin_chat", description: "Pin a chat to the top of the list (or unpin).", inputSchema: obj({ chat: CHAT, unpin: S("boolean") }, ["chat"]), mutating: true, run: (a) => tg.pinDialog(a.chat, { unpin: !!a.unpin }) },
  { name: "tg_block_user", description: "Block (or unblock) a user.", inputSchema: obj({ user: CHAT, unblock: S("boolean") }, ["user"]), mutating: true, run: (a) => tg.blockUser(a.user, { unblock: !!a.unblock }) },
  { name: "tg_add_contact", description: "Add a user to contacts (optionally with a custom name).", inputSchema: obj({ user: CHAT, firstName: S("string"), lastName: S("string"), phone: S("string") }, ["user"]), mutating: true, run: (a) => tg.addContact(a.user, { firstName: a.firstName, lastName: a.lastName || "", phone: a.phone || "" }) },
  { name: "tg_update_profile", description: "Change your first/last name or bio.", inputSchema: obj({ firstName: S("string"), lastName: S("string"), bio: S("string") }), mutating: true, run: (a) => tg.updateProfile(a) },
  { name: "tg_set_online", description: "Set your online status (true=online, false=offline).", inputSchema: obj({ online: S("boolean") }, ["online"]), mutating: true, run: (a) => tg.setOnline(!!a.online) },
  { name: "tg_send_poll", description: "Send a poll (or quiz with correctIndex).", inputSchema: obj({ chat: CHAT, question: S("string"), answers: S("array", { items: { type: "string" } }), anonymous: S("boolean"), multiple: S("boolean"), quiz: S("boolean"), correctIndex: S("number") }, ["chat", "question", "answers"]), mutating: true, run: (a) => tg.sendPoll(a.chat, a.question, a.answers, { anonymous: a.anonymous !== false, multiple: !!a.multiple, quiz: !!a.quiz, correctIndex: a.correctIndex ?? null }) },
  { name: "tg_vote", description: "Vote in a poll (option indexes, 0-based).", inputSchema: obj({ chat: CHAT, messageId: S("number"), options: S("array", { items: { type: "number" } }) }, ["chat", "messageId", "options"]), mutating: true, run: (a) => tg.vote(a.chat, a.messageId, a.options) },
  {
    name: "tg_raw",
    description: "Read-only escape hatch: invoke an MTProto query method by name (only Get*/Search*/Check*/Resolve*/Load* are allowed), e.g. namespace 'messages', method 'GetPeerDialogs'. String values in peer/channel/id/user params are resolved to input peers automatically.",
    inputSchema: obj({ namespace: S("string"), method: S("string"), params: S("object") }, ["method"]),
    run: (a) => tg.rawInvoke(a.namespace || "", a.method, a.params || {}),
  },

  // ---------- AyuGram ----------
  {
    name: "ayu_status",
    description: "AyuGram Desktop on this PC: folder, running?, version, number of accounts, ayudata.db size and archive counts (deleted/edited messages), archiving and ghost-mode settings.",
    inputSchema: obj({}),
    run: () => ayu.status(),
  },
  { name: "ayu_settings", description: "Read AyuGram's ayu_settings.json (ghost mode, marks, UI toggles…).", inputSchema: obj({}), run: () => ayu.settings() },
  {
    name: "ayu_deleted_messages",
    description: "Messages that were DELETED by others but preserved by AyuGram (local ayudata.db). Filter by chat (dialogId as AyuGram stores it: users positive, groups/channels negative; -100… ids are accepted), sender (fromId), account, date range, text substring. resolveNames=true asks the live Telegram session for chat/sender names.",
    inputSchema: obj({ dialogId: S("string"), fromId: S("string"), accountId: S("string", { description: "AyuGram account user id (see ayu_status)" }), since: S("string", { description: "ISO date" }), until: S("string"), text: S("string"), topicId: S("number"), limit: S("number", { description: "default 50" }), offset: S("number"), order: S("string", { description: "desc (default) or asc" }), resolveNames: S("boolean") }),
    run: async (a) => {
      const r = ayu.query("deleted", a, { limit: a.limit || 50, offset: a.offset || 0, order: a.order || "desc" });
      if (a.resolveNames) await ayu.resolveNames(r.rows, tg);
      return r;
    },
  },
  {
    name: "ayu_edited_messages",
    description: "Previous versions of messages that were EDITED, preserved by AyuGram (local ayudata.db). Same filters as ayu_deleted_messages.",
    inputSchema: obj({ dialogId: S("string"), fromId: S("string"), accountId: S("string"), since: S("string"), until: S("string"), text: S("string"), topicId: S("number"), minMessageId: S("number"), limit: S("number"), offset: S("number"), order: S("string"), resolveNames: S("boolean") }),
    run: async (a) => {
      const r = ayu.query("edited", a, { limit: a.limit || 50, offset: a.offset || 0, order: a.order || "desc" });
      if (a.resolveNames) await ayu.resolveNames(r.rows, tg);
      return r;
    },
  },
  {
    name: "ayu_top_dialogs",
    description: "Which chats have the most archived deleted (or edited) messages in AyuGram's database.",
    inputSchema: obj({ kind: S("string", { description: "deleted (default) or edited" }), limit: S("number"), accountId: S("string"), resolveNames: S("boolean") }),
    run: async (a) => {
      const r = ayu.topDialogs(a.kind || "deleted", { limit: a.limit || 30, accountId: a.accountId || null });
      if (a.resolveNames) {
        for (const d of r.dialogs) {
          const rows = [{ dialogId: d.dialogId, fromId: "0" }];
          await ayu.resolveNames(rows, tg);
          d.title = rows[0].dialog;
        }
      }
      return r;
    },
  },
  {
    name: "ayu_message_history",
    description: "Everything AyuGram archived for ONE message id in a chat: deleted copy and/or all edit versions, oldest first.",
    inputSchema: obj({ dialogId: S("string"), messageId: S("number") }, ["dialogId", "messageId"]),
    run: (a) => {
      const f = { dialogId: a.dialogId, messageId: Number(a.messageId) };
      const del = ayu.query("deleted", f, { limit: 5, order: "asc" }).rows;
      const ed = ayu.query("edited", f, { limit: 200, order: "asc" }).rows;
      return { messageId: Number(a.messageId), editVersions: ed, deleted: del[0] || null };
    },
  },
  { name: "ayu_launch", description: "Start AyuGram (or bring its window to front if already running).", inputSchema: obj({}), run: () => ayu.launch() },
  {
    name: "ayu_open_chat",
    description: "Open a chat (optionally at a message) in the AyuGram window via tg:// deep link: username, phone, channelId+messageId (private channels), userId, or a t.me/tg:// URL.",
    inputSchema: obj({ username: S("string"), phone: S("string"), channelId: S("string"), userId: S("string"), messageId: S("number"), url: S("string") }),
    run: (a) => ayu.openChat(a),
  },
];

for (const m of MIXINS) tools.push(...m.tools(tg, ayu));
const byName = new Map(tools.map((t) => [t.name, t]));

function safeJson(value) {
  return JSON.stringify(
    value,
    (k, v) => {
      if (typeof v === "bigint") return v.toString();
      if (v && typeof v === "object" && typeof v.toJSNumber === "function") return v.toString(); // big-integer
      if (v instanceof Uint8Array || Buffer.isBuffer(v)) return `<${v.length} bytes>`;
      if (v && typeof v === "object" && v.className && typeof v.originalArgs === "object") return v.originalArgs ? { _: v.className, ...v.originalArgs } : v; // GramJS TL objects
      return v;
    },
    2
  );
}

export async function callTool(name, args = {}) {
  const t = byName.get(name);
  if (!t) throw new Error("Unknown tool " + name);
  const exec = () => t.run(args || {});
  try {
    const res = t.mutating ? await queue.run(exec) : await exec();
    return { ok: true, text: safeJson(res === undefined ? { ok: true } : res) };
  } catch (e) {
    return { ok: false, text: rpcMessage(e) };
  }
}

export function toolList() {
  return tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
}
