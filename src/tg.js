// Telegram client wrapper on top of GramJS (MTProto, your own user account).
// Everything the MCP tools need: connection + login state machine, peer
// resolution by id / @username / phone / fuzzy title, message serialization,
// reads and writes. No UI automation involved, so AyuGram may be running or
// not; this is a separate authorized session of the same account.

import fs from "node:fs";
import path from "node:path";
import { TelegramClient, Api, utils, helpers } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { Logger } from "telegram/extensions/Logger.js";
import bigInt from "big-integer";
import { getCredentials, readSession, writeSession, deviceProfile, activeUserId, accountInfo, listAccounts, setActiveAccount } from "./config.js";

const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);
const str = (v) => (v === undefined || v === null ? null : v.toString());

function displayName(e) {
  if (!e) return null;
  try {
    return utils.getDisplayName(e) || e.username || null;
  } catch {
    return null;
  }
}

function peerKind(e) {
  if (!e) return "unknown";
  if (e instanceof Api.User) return e.bot ? "bot" : "user";
  if (e instanceof Api.Chat) return "group";
  if (e instanceof Api.Channel) return e.megagroup ? "supergroup" : e.broadcast ? "channel" : "channel";
  return e.className || "unknown";
}

export function describeMedia(media) {
  if (!media) return null;
  if (media instanceof Api.MessageMediaPhoto) return { type: "photo", spoiler: !!media.spoiler, ttl: media.ttlSeconds || undefined };
  if (media instanceof Api.MessageMediaDocument) {
    const d = media.document;
    const out = { type: "document", mime: d?.mimeType, size: d?.size ? Number(d.size) : undefined, fileName: undefined };
    for (const a of d?.attributes || []) {
      if (a instanceof Api.DocumentAttributeFilename) out.fileName = a.fileName;
      else if (a instanceof Api.DocumentAttributeSticker) { out.type = "sticker"; out.emoji = a.alt; }
      else if (a instanceof Api.DocumentAttributeAudio) { out.type = a.voice ? "voice" : "audio"; out.duration = a.duration; out.title = a.title; out.performer = a.performer; }
      else if (a instanceof Api.DocumentAttributeVideo) { out.type = a.roundMessage ? "video_note" : "video"; out.duration = a.duration; out.width = a.w; out.height = a.h; }
      else if (a instanceof Api.DocumentAttributeAnimated) out.type = "gif";
    }
    if (media.spoiler) out.spoiler = true;
    return out;
  }
  if (media instanceof Api.MessageMediaWebPage) {
    const w = media.webpage;
    return { type: "webpage", url: w?.url, title: w?.title, description: w?.description?.slice(0, 200) };
  }
  if (media instanceof Api.MessageMediaPoll) {
    return {
      type: "poll",
      question: media.poll?.question?.text ?? media.poll?.question,
      closed: !!media.poll?.closed,
      quiz: !!media.poll?.quiz,
      answers: (media.poll?.answers || []).map((a, i) => ({ index: i, text: a.text?.text ?? a.text, voters: media.results?.results?.[i]?.voters })),
      totalVoters: media.results?.totalVoters,
    };
  }
  if (media instanceof Api.MessageMediaGeo || media instanceof Api.MessageMediaGeoLive)
    return { type: "geo", lat: media.geo?.lat, long: media.geo?.long };
  if (media instanceof Api.MessageMediaContact) return { type: "contact", phone: media.phoneNumber, firstName: media.firstName, lastName: media.lastName, userId: str(media.userId) };
  if (media instanceof Api.MessageMediaDice) return { type: "dice", emoji: media.emoticon, value: media.value };
  if (media instanceof Api.MessageMediaVenue) return { type: "venue", title: media.title, address: media.address };
  if (media instanceof Api.MessageMediaStory) return { type: "story" };
  if (media instanceof Api.MessageMediaGiveaway) return { type: "giveaway" };
  return { type: media.className };
}

export function serializeMessage(m, { full = false } = {}) {
  if (!m) return null;
  const sender = m._sender ?? m.sender;
  const out = {
    id: m.id,
    date: iso(m.date),
    out: !!m.out,
    senderId: str(m.senderId),
    sender: displayName(sender),
    senderUsername: sender?.username || undefined,
    text: m.message ?? "",
  };
  if (m.replyTo?.replyToMsgId) out.replyToMsgId = m.replyTo.replyToMsgId;
  if (m.replyTo?.quoteText) out.replyQuote = m.replyTo.quoteText;
  if (m.editDate) out.editDate = iso(m.editDate);
  if (m.fwdFrom) out.forwardedFrom = { fromId: str(m.fwdFrom.fromId ? utils.getPeerId(m.fwdFrom.fromId) : null), fromName: m.fwdFrom.fromName, postAuthor: m.fwdFrom.postAuthor, date: iso(m.fwdFrom.date) };
  const media = describeMedia(m.media);
  if (media && media.type !== "webpage") out.media = media;
  else if (media) out.webpage = media;
  if (m.reactions?.results?.length)
    out.reactions = m.reactions.results.map((r) => ({
      emoji: r.reaction?.emoticon ?? (r.reaction?.documentId ? `custom:${r.reaction.documentId}` : r.reaction?.className),
      count: r.count,
      mine: r.chosenOrder !== undefined && r.chosenOrder !== null,
    }));
  if (m.views) out.views = m.views;
  if (m.forwards) out.forwards = m.forwards;
  if (m.pinned) out.pinned = true;
  if (m.mentioned) out.mentioned = true;
  if (m.silent) out.silent = true;
  if (m.viaBotId) out.viaBotId = str(m.viaBotId);
  if (m.groupedId) out.groupedId = str(m.groupedId);
  if (m.action) out.service = m.action.className.replace(/^MessageAction/, "");
  if (m.replies?.replies) out.replies = m.replies.replies;
  if (m.postAuthor) out.postAuthor = m.postAuthor;
  if (full && m.entities?.length) out.entities = m.entities.map((e) => ({ type: e.className.replace(/^MessageEntity/, ""), offset: e.offset, length: e.length, url: e.url, userId: str(e.userId) }));
  return out;
}

export function serializeEntity(e, { full = false } = {}) {
  if (!e) return null;
  const base = { id: str(utils.getPeerId(e)), kind: peerKind(e), title: displayName(e), username: e.username || e.usernames?.[0]?.username || undefined };
  if (e instanceof Api.User) {
    Object.assign(base, {
      firstName: e.firstName,
      lastName: e.lastName,
      phone: e.phone,
      bot: !!e.bot,
      premium: !!e.premium || undefined,
      verified: !!e.verified || undefined,
      contact: !!e.contact || undefined,
      deleted: !!e.deleted || undefined,
      status: e.status?.className?.replace(/^UserStatus/, "") || undefined,
      lastSeen: e.status?.wasOnline ? iso(e.status.wasOnline) : undefined,
    });
  } else if (e instanceof Api.Channel) {
    Object.assign(base, { broadcast: !!e.broadcast, megagroup: !!e.megagroup, forum: !!e.forum || undefined, participantsCount: e.participantsCount, verified: !!e.verified || undefined, restricted: !!e.restricted || undefined, creator: !!e.creator || undefined, left: !!e.left || undefined });
  } else if (e instanceof Api.Chat) {
    Object.assign(base, { participantsCount: e.participantsCount, creator: !!e.creator || undefined, left: !!e.left || undefined });
  }
  if (!full) for (const k of Object.keys(base)) if (base[k] === undefined) delete base[k];
  return base;
}

export function serializeDialog(d) {
  const e = d.entity;
  const m = d.message;
  const out = {
    id: str(d.id),
    title: d.title,
    kind: peerKind(e),
    username: e?.username || undefined,
    unreadCount: d.unreadCount,
    unreadMentions: d.unreadMentionsCount || undefined,
    pinned: d.pinned || undefined,
    archived: d.archived || undefined,
    muted: d.dialog?.notifySettings?.muteUntil ? d.dialog.notifySettings.muteUntil > Date.now() / 1000 : undefined,
    lastMessage: m ? { id: m.id, date: iso(m.date), out: !!m.out, sender: displayName(m._sender ?? m.sender), text: (m.message || (m.media ? `[${describeMedia(m.media)?.type}]` : m.action?.className || "")).slice(0, 160) } : null,
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

function rpcMessage(err) {
  if (!err) return "unknown error";
  if (err.errorMessage) {
    if (err.errorMessage === "FLOOD_WAIT" || err.errorMessage.startsWith("FLOOD_WAIT")) return `FLOOD_WAIT: Telegram asks to wait ${err.seconds || "?"} seconds before retrying`;
    return `${err.errorMessage}${err.seconds ? ` (${err.seconds}s)` : ""}`;
  }
  return err.message || String(err);
}

export class TgClient {
  constructor() {
    this.client = null;
    this._dialogCache = { at: 0, list: [] };
    this.login = { stage: "idle", error: null, phone: null, codeViaApp: null, resolveCode: null, resolvePassword: null, waiters: [] };
  }

  // ---------- connection / auth ----------

  async _create() {
    const { apiId, apiHash, configured } = getCredentials();
    if (!configured) throw new Error("API credentials not configured. Get api_id/api_hash at https://my.telegram.org (API development tools), then call tg_configure or set TG_API_ID / TG_API_HASH.");
    const dev = deviceProfile();
    const client = new TelegramClient(new StringSession(readSession()), apiId, apiHash, {
      connectionRetries: 5,
      floodSleepThreshold: 30,
      baseLogger: new Logger("error"),
      deviceModel: dev.deviceModel,
      appVersion: dev.appVersion,
      systemVersion: dev.systemVersion,
      langCode: dev.langCode,
      systemLangCode: dev.systemLangCode,
    });
    this.account = accountInfo();
    // Serialize every RPC on this connection: no concurrent bursts that race
    // msg-ids, and gentle on a session shared with a running AyuGram. A tiny
    // gap between calls avoids the server rejecting close-packed msg-ids.
    const origInvoke = client.invoke.bind(client);
    let lock = Promise.resolve();
    const gapMs = Number(process.env.TG_INVOKE_GAP_MS || (this.account?.mode === "shared" ? 250 : 60));
    client.invoke = (req, dc) => {
      const run = async () => {
        const wait = gapMs - (Date.now() - (this._lastInvokeAt || 0));
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        for (let attempt = 0; ; attempt++) {
          try {
            return await origInvoke(req, dc);
          } catch (e) {
            const m = e.errorMessage || e.message || "";
            if (/MSGID_DECREASE|MSG_ID_INVALID|BAD_MSG|AUTH_RESTART/.test(m) && attempt < 4) {
              // Regenerate the MTProto session (fresh session_id + msg-id space).
              try { await client._sender?.reconnect(); } catch {}
              await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
              continue;
            }
            throw e;
          } finally {
            this._lastInvokeAt = Date.now();
          }
        }
      };
      const p = lock.then(run, run);
      lock = p.then(() => undefined, () => undefined);
      return p;
    };
    client.setLogLevel("error");
    return client;
  }

  async _ayuRunning() {
    try {
      const { execFile } = await import("node:child_process");
      return await new Promise((res) => execFile("tasklist", ["/FI", "IMAGENAME eq AyuGram.exe", "/FO", "CSV", "/NH"], { windowsHide: true }, (e, o) => res(!e && /AyuGram\.exe/.test(String(o)))));
    } catch {
      return false;
    }
  }

  async ensureConnected() {
    const acc = accountInfo();
    if (acc?.unsafeConcurrent && process.env.TG_ALLOW_SHARED !== "1") {
      if (await this._ayuRunning())
        throw new Error(
          `Account ${acc.userId} (${acc.label}) uses a session shared with AyuGram; connecting while AyuGram runs disrupts its message sync. ` +
            `Switch to an independent account with tg_use_account, or close AyuGram, or run tg_login to create an independent session for this account (needs its 2FA password). ` +
            `To override for this process set TG_ALLOW_SHARED=1.`
        );
    }
    if (!this.client) this.client = await this._create();
    if (!this.client.connected) await this.client.connect();
    return this.client;
  }

  async isAuthorized() {
    try {
      const c = await this.ensureConnected();
      return await c.checkAuthorization();
    } catch {
      return false;
    }
  }

  async ensureAuthorized() {
    const c = await this.ensureConnected();
    if (this._authorizedClient === c && Date.now() - (this._authCheckedAt || 0) < 60_000) return c;
    // Check once per connection; a transient RPC failure must not be reported as "not logged in".
    let ok = false;
    let lastErr = null;
    for (let i = 0; i < 3 && !ok; i++) {
      try {
        await c.invoke(new Api.updates.GetState());
        ok = true;
      } catch (e) {
        lastErr = e;
        if (/AUTH_KEY|SESSION_REVOKED|USER_DEACTIVATED|AUTH_KEY_UNREGISTERED/.test(e.errorMessage || "")) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    if (!ok) throw new Error(`Not logged in or connection problem (${rpcMessage(lastErr)}). Call tg_status; to log in use tg_login_start / tg_login_code.`);
    this._authorizedClient = c;
    this._authCheckedAt = Date.now();
    return c;
  }

  async status() {
    const creds = getCredentials();
    const acc = accountInfo();
    const out = { credentialsConfigured: creds.configured, apiId: creds.configured ? creds.apiId : null, account: acc ? { userId: acc.userId, label: acc.label, mode: acc.mode } : null, accounts: listAccounts().length, hasSession: !!readSession(), connected: false, authorized: false, login: { stage: this.login.stage, error: this.login.error, phone: this.login.phone } };
    if (!creds.configured) return out;
    try {
      const c = await this.ensureConnected();
      out.connected = !!c.connected;
      out.authorized = await c.checkAuthorization();
      if (out.authorized) {
        const me = await c.getMe();
        out.me = serializeEntity(me);
      }
    } catch (e) {
      out.error = rpcMessage(e);
    }
    return out;
  }

  _setStage(stage, extra = {}) {
    Object.assign(this.login, { stage, ...extra });
    const ws = this.login.waiters;
    this.login.waiters = [];
    for (const w of ws) w(stage);
  }

  _waitStageChange(timeoutMs = 60_000) {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve("timeout"), timeoutMs);
      this.login.waiters.push((s) => {
        clearTimeout(t);
        resolve(s);
      });
    });
  }

  /** Begin interactive login: sends a code to the phone (arrives in an already logged-in Telegram app, e.g. AyuGram, or via SMS). */
  async loginStart(phone, { forceSMS = false } = {}) {
    const c = await this.ensureConnected();
    if (await c.checkAuthorization()) return { ok: true, alreadyAuthorized: true, me: serializeEntity(await c.getMe()) };
    if (this.login.stage === "waiting_code" || this.login.stage === "waiting_password") return { ok: false, stage: this.login.stage, note: "A login is already in progress; send tg_login_code / tg_login_password, or tg_logout to reset." };
    const RETRYABLE = new Set(["PHONE_CODE_INVALID", "PASSWORD_HASH_INVALID", "PHONE_CODE_EMPTY"]);
    this._setStage("sending_code", { error: null, phone });
    c.start({
      phoneNumber: phone,
      forceSMS,
      phoneCode: async (viaApp) => {
        return new Promise((resolve) => {
          this.login.resolveCode = resolve;
          this._setStage("waiting_code", { codeViaApp: viaApp });
        });
      },
      password: async () => {
        return new Promise((resolve) => {
          this.login.resolvePassword = resolve;
          this._setStage("waiting_password");
        });
      },
      onError: async (err) => {
        const msg = rpcMessage(err);
        this.login.error = msg;
        if (RETRYABLE.has(err.errorMessage)) return false; // GramJS will ask again
        this._setStage("error", { error: msg });
        return true;
      },
    })
      .then(async () => {
        writeSession(c.session.save());
        this._setStage("done", { error: null });
      })
      .catch((e) => {
        if (this.login.stage !== "error") this._setStage("error", { error: rpcMessage(e) });
      });
    const s = await this._waitStageChange(45_000);
    return this._loginReport(s);
  }

  async loginCode(code) {
    if (this.login.stage !== "waiting_code" || !this.login.resolveCode) return { ok: false, stage: this.login.stage, error: this.login.error, note: "Not waiting for a code. Call tg_login_start first." };
    const r = this.login.resolveCode;
    this.login.resolveCode = null;
    this._setStage("checking_code");
    r(String(code).replace(/\D/g, ""));
    const s = await this._waitStageChange(45_000);
    return this._loginReport(s);
  }

  async loginPassword(password) {
    if (this.login.stage !== "waiting_password" || !this.login.resolvePassword) return { ok: false, stage: this.login.stage, error: this.login.error, note: "Not waiting for a 2FA password." };
    const r = this.login.resolvePassword;
    this.login.resolvePassword = null;
    this._setStage("checking_password");
    r(password);
    const s = await this._waitStageChange(45_000);
    return this._loginReport(s);
  }

  async _loginReport(stage) {
    const L = this.login;
    const base = { stage: L.stage, error: L.error || undefined };
    switch (L.stage) {
      case "waiting_code":
        return { ok: true, ...base, next: "tg_login_code", note: L.codeViaApp ? "Code sent to your other Telegram app (check AyuGram)." : "Code sent via SMS/call.", ...(L.error ? { retry: "Previous attempt failed: " + L.error } : {}) };
      case "waiting_password":
        return { ok: true, ...base, next: "tg_login_password", note: "Two-step verification (cloud password) is enabled." };
      case "done": {
        const me = await this.client.getMe();
        this._setStage("idle", { error: null });
        return { ok: true, stage: "done", authorized: true, me: serializeEntity(me) };
      }
      case "error":
        this._setStage("idle");
        return { ok: false, ...base };
      default:
        return { ok: false, ...base, note: stage === "timeout" ? "Timed out waiting for Telegram; check tg_status." : undefined };
    }
  }

  /** Switch the active account (sessions are stored per account). Never logs anything out. */
  async useAccount(userId) {
    const info = setActiveAccount(String(userId));
    try {
      await this.client?.disconnect();
    } catch {}
    this.client = null;
    this._dialogCache = { at: 0, list: [] };
    this._setStage("idle", { error: null, resolveCode: null, resolvePassword: null });
    return { ok: true, active: { userId: info.userId, label: info.label, mode: info.mode } };
  }

  listAccounts() {
    return { active: activeUserId(), accounts: listAccounts() };
  }

  // ---------- peers ----------

  async dialogs({ limit = 200, force = false } = {}) {
    const fresh = Date.now() - this._dialogCache.at < 30_000 && this._dialogCache.list.length >= Math.min(limit, this._dialogCache.list.length);
    if (!force && fresh && this._dialogCache.limit >= limit) return this._dialogCache.list.slice(0, limit);
    const c = await this.ensureAuthorized();
    const list = await c.getDialogs({ limit });
    this._dialogCache = { at: Date.now(), list, limit };
    return list;
  }

  /** Resolve a chat reference: "me", numeric id (incl. -100…), @username, +phone, t.me link, or (part of) a dialog title. */
  async resolve(ref) {
    const c = await this.ensureAuthorized();
    if (ref === undefined || ref === null || ref === "") throw new Error("chat is required");
    if (typeof ref === "object" && ref.className) return ref;
    let s = String(ref).trim();
    if (/^(me|self|saved|saved messages)$/i.test(s)) return await c.getEntity("me");
    const link = s.match(/(?:https?:\/\/)?t\.me\/(?:@)?([A-Za-z0-9_]{4,})\/?$/) || s.match(/^tg:\/\/resolve\?domain=([A-Za-z0-9_]+)/);
    if (link) s = "@" + link[1];
    if (/^-?\d+$/.test(s)) {
      try {
        return await c.getEntity(bigInt(s));
      } catch (e) {
        // plain positive ids for channels are often given without the -100 prefix
        if (!s.startsWith("-")) {
          for (const alt of ["-100" + s, "-" + s]) {
            try { return await c.getEntity(bigInt(alt)); } catch {}
          }
        }
        throw new Error(`Cannot resolve id ${s}: ${rpcMessage(e)} (the peer must be in your dialogs/contacts, or use @username)`);
      }
    }
    if (s.startsWith("@") || s.startsWith("+")) return await c.getEntity(s);
    if (/^[A-Za-z0-9_]{5,32}$/.test(s)) {
      try { return await c.getEntity(s); } catch {}
    }
    const q = s.toLowerCase();
    const list = await this.dialogs({ limit: 500 });
    let hit = list.find((d) => (d.title || "").toLowerCase() === q) || list.find((d) => (d.title || "").toLowerCase().includes(q)) || list.find((d) => (d.entity?.username || "").toLowerCase() === q.replace(/^@/, ""));
    if (hit) return hit.entity;
    try {
      const found = await c.invoke(new Api.contacts.Search({ q: s, limit: 5 }));
      const e = found.users[0] || found.chats[0];
      if (e) return e;
    } catch {}
    throw new Error(`No chat matched "${ref}". Use tg_find_chat or an @username / numeric id.`);
  }

  async whoami() {
    const c = await this.ensureAuthorized();
    return serializeEntity(await c.getMe(), { full: true });
  }

  async listDialogs({ limit = 50, unreadOnly = false, kind = null, archived = null, query = null } = {}) {
    let list = await this.dialogs({ limit: Math.max(limit, unreadOnly || query || kind ? 500 : limit), force: unreadOnly });
    if (unreadOnly) list = list.filter((d) => d.unreadCount > 0 || d.unreadMentionsCount > 0);
    if (archived !== null && archived !== undefined) list = list.filter((d) => !!d.archived === !!archived);
    if (kind) list = list.filter((d) => peerKind(d.entity) === kind || (kind === "group" && ["group", "supergroup"].includes(peerKind(d.entity))));
    if (query) {
      const q = query.toLowerCase();
      list = list.filter((d) => (d.title || "").toLowerCase().includes(q) || (d.entity?.username || "").toLowerCase().includes(q));
    }
    return { count: Math.min(list.length, limit), total: list.length, dialogs: list.slice(0, limit).map(serializeDialog) };
  }

  async findChat(query, { limit = 10 } = {}) {
    const q = query.toLowerCase().replace(/^@/, "");
    const list = await this.dialogs({ limit: 500 });
    const local = list.filter((d) => (d.title || "").toLowerCase().includes(q) || (d.entity?.username || "").toLowerCase().includes(q)).slice(0, limit).map(serializeDialog);
    let global = [];
    if (local.length < limit) {
      try {
        const c = await this.ensureAuthorized();
        const r = await c.invoke(new Api.contacts.Search({ q: query, limit }));
        global = [...r.users, ...r.chats].map((e) => serializeEntity(e));
      } catch {}
    }
    return { local, global };
  }

  async chatInfo(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const out = serializeEntity(e, { full: true });
    try {
      if (e instanceof Api.User) {
        const f = await c.invoke(new Api.users.GetFullUser({ id: e }));
        out.bio = f.fullUser.about;
        out.commonChatsCount = f.fullUser.commonChatsCount;
        out.blocked = !!f.fullUser.blocked || undefined;
        out.birthday = f.fullUser.birthday ? `${f.fullUser.birthday.day}.${f.fullUser.birthday.month}${f.fullUser.birthday.year ? "." + f.fullUser.birthday.year : ""}` : undefined;
      } else if (e instanceof Api.Channel) {
        const f = await c.invoke(new Api.channels.GetFullChannel({ channel: e }));
        out.about = f.fullChat.about;
        out.participantsCount = f.fullChat.participantsCount;
        out.onlineCount = f.fullChat.onlineCount;
        out.linkedChatId = str(f.fullChat.linkedChatId);
        out.pinnedMsgId = f.fullChat.pinnedMsgId;
        out.slowmodeSeconds = f.fullChat.slowmodeSeconds;
        out.inviteLink = f.fullChat.exportedInvite?.link;
      } else if (e instanceof Api.Chat) {
        const f = await c.invoke(new Api.messages.GetFullChat({ chatId: e.id }));
        out.about = f.fullChat.about;
        out.pinnedMsgId = f.fullChat.pinnedMsgId;
        out.inviteLink = f.fullChat.exportedInvite?.link;
      }
    } catch (err) {
      out.fullInfoError = rpcMessage(err);
    }
    for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
    return out;
  }

  // ---------- reading ----------

  async readMessages(ref, { limit = 30, offsetId = 0, minId = 0, maxId = 0, search = null, fromUser = null, filter = null, replyTo = null, full = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const params = { limit, offsetId, minId, maxId };
    if (search) params.search = search;
    if (fromUser) params.fromUser = await this.resolve(fromUser);
    if (replyTo) params.replyTo = replyTo;
    if (filter) {
      const map = { photos: Api.InputMessagesFilterPhotos, videos: Api.InputMessagesFilterVideo, documents: Api.InputMessagesFilterDocument, links: Api.InputMessagesFilterUrl, voice: Api.InputMessagesFilterVoice, music: Api.InputMessagesFilterMusic, gifs: Api.InputMessagesFilterGif, pinned: Api.InputMessagesFilterPinned, photo_video: Api.InputMessagesFilterPhotoVideo };
      const F = map[filter];
      if (!F) throw new Error("filter must be one of " + Object.keys(map).join(", "));
      params.filter = new F();
    }
    const msgs = await c.getMessages(e, params);
    const list = msgs.map((m) => serializeMessage(m, { full }));
    list.sort((a, b) => a.id - b.id);
    return { chat: serializeEntity(e), count: list.length, total: msgs.total, messages: list };
  }

  async getMessages(ref, ids) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const msgs = await c.getMessages(e, { ids: ids.map(Number) });
    return { chat: serializeEntity(e), messages: msgs.filter(Boolean).map((m) => serializeMessage(m, { full: true })) };
  }

  async loadHistory(ref, { maxMessages = 5000, minId = 0, saveTo = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const out = [];
    for await (const m of c.iterMessages(e, { limit: maxMessages, minId })) {
      out.push(serializeMessage(m));
      if (out.length >= maxMessages) break;
    }
    out.sort((a, b) => a.id - b.id);
    const res = { chat: serializeEntity(e), count: out.length, reachedStart: out.length < maxMessages, messages: out };
    if (saveTo) {
      fs.mkdirSync(path.dirname(saveTo), { recursive: true });
      fs.writeFileSync(saveTo, JSON.stringify(res, null, 2), "utf8");
      return { chat: res.chat, count: res.count, reachedStart: res.reachedStart, savedTo: saveTo, firstThree: out.slice(0, 3), lastThree: out.slice(-3) };
    }
    const CAP = 500;
    if (out.length > CAP) return { ...res, truncated: true, messages: out.slice(-CAP) };
    return res;
  }

  async searchGlobal(query, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.SearchGlobal({ q: query, filter: new Api.InputMessagesFilterEmpty(), minDate: 0, maxDate: 0, offsetRate: 0, offsetPeer: new Api.InputPeerEmpty(), offsetId: 0, limit }));
    const ents = new Map();
    for (const u of r.users || []) ents.set(str(utils.getPeerId(u)), u);
    for (const ch of r.chats || []) ents.set(str(utils.getPeerId(ch)), ch);
    const messages = (r.messages || []).map((m) => {
      const chatId = m.peerId ? str(utils.getPeerId(m.peerId)) : null;
      const fromId = m.fromId ? str(utils.getPeerId(m.fromId)) : chatId;
      return { chatId, chat: displayName(ents.get(chatId)), id: m.id, date: iso(m.date), senderId: fromId, sender: displayName(ents.get(fromId)), text: m.message ?? "", media: describeMedia(m.media) || undefined };
    });
    return { count: messages.length, messages };
  }

  async listUnread({ limit = 100 } = {}) {
    const list = await this.dialogs({ limit: 500, force: true });
    const unread = list.filter((d) => d.unreadCount > 0 || d.unreadMentionsCount > 0).slice(0, limit).map(serializeDialog);
    return { count: unread.length, totalUnreadMessages: unread.reduce((a, d) => a + (d.unreadCount || 0), 0), dialogs: unread };
  }

  async listContacts() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.contacts.GetContacts({ hash: bigInt.zero }));
    return { count: r.users?.length || 0, contacts: (r.users || []).map((u) => serializeEntity(u)) };
  }

  async listMembers(ref, { limit = 100, search = "" } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const parts = await c.getParticipants(e, { limit, search: search || undefined });
    return { chat: serializeEntity(e), count: parts.length, total: parts.total, members: parts.map((u) => serializeEntity(u)) };
  }

  async listFolders() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetDialogFilters());
    const filters = (r.filters || r).filter((f) => f.id !== undefined);
    return { folders: filters.map((f) => ({ id: f.id, title: f.title?.text ?? f.title, emoticon: f.emoticon, includePeers: (f.includePeers || []).length, excludePeers: (f.excludePeers || []).length, contacts: !!f.contacts || undefined, groups: !!f.groups || undefined, channels: !!f.channels || undefined, bots: !!f.bots || undefined, excludeMuted: !!f.excludeMuted || undefined })) };
  }

  async downloadMedia(ref, messageId, { outDir, fileName = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const [m] = await c.getMessages(e, { ids: [Number(messageId)] });
    if (!m || !m.media) throw new Error("Message not found or has no media");
    const info = describeMedia(m.media) || {};
    const extByMime = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "video/mp4": ".mp4", "audio/ogg": ".ogg", "audio/mpeg": ".mp3", "image/gif": ".gif", "application/pdf": ".pdf" };
    let name = fileName || info.fileName || `${str(utils.getPeerId(e))}_${m.id}${info.type === "photo" ? ".jpg" : extByMime[info.mime] || ""}`;
    fs.mkdirSync(outDir, { recursive: true });
    const target = path.join(outDir, name);
    const buf = await c.downloadMedia(m, {});
    if (!buf) throw new Error("Download returned nothing");
    fs.writeFileSync(target, buf);
    return { savedTo: target, bytes: buf.length, media: info };
  }

  async downloadProfilePhoto(ref, { outDir, big = true } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const buf = await c.downloadProfilePhoto(e, { isBig: big });
    if (!buf || !buf.length) return { savedTo: null, note: "No profile photo" };
    fs.mkdirSync(outDir, { recursive: true });
    const target = path.join(outDir, `profile_${str(utils.getPeerId(e))}.jpg`);
    fs.writeFileSync(target, buf);
    return { savedTo: target, bytes: buf.length };
  }

  // ---------- writing ----------

  async sendMessage(ref, text, { replyTo = null, topicId = null, parseMode = null, silent = false, scheduleAt = null, linkPreview = true, noForwards = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const params = { message: text, silent, linkPreview, noforwards: noForwards };
    if (replyTo) params.replyTo = Number(replyTo);
    if (topicId) params.topMsgId = Number(topicId);
    if (parseMode) params.parseMode = parseMode;
    if (scheduleAt) params.schedule = Math.floor(new Date(scheduleAt).getTime() / 1000);
    const m = await c.sendMessage(e, params);
    return { ok: true, chat: serializeEntity(e), message: serializeMessage(m) };
  }

  async sendFile(ref, filePath, { caption = "", replyTo = null, asDocument = false, voice = false, silent = false, parseMode = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (!fs.existsSync(filePath)) throw new Error("File not found: " + filePath);
    const params = { file: filePath, caption, forceDocument: asDocument, voiceNote: voice, silent };
    if (replyTo) params.replyTo = Number(replyTo);
    if (parseMode) params.parseMode = parseMode;
    const m = await c.sendFile(e, params);
    return { ok: true, chat: serializeEntity(e), message: serializeMessage(m) };
  }

  async editMessage(ref, messageId, text, { parseMode = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const params = { message: Number(messageId), text };
    if (parseMode) params.parseMode = parseMode;
    const m = await c.editMessage(e, params);
    return { ok: true, message: serializeMessage(m) };
  }

  async deleteMessages(ref, ids, { revoke = true } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.deleteMessages(e, ids.map(Number), { revoke });
    const affected = Array.isArray(r) ? r.reduce((a, x) => a + (x.ptsCount || 0), 0) : undefined;
    return { ok: true, requested: ids.length, affected };
  }

  async forwardMessages(fromRef, ids, toRef, { silent = false, dropAuthor = false } = {}) {
    const c = await this.ensureAuthorized();
    const from = await this.resolve(fromRef);
    const to = await this.resolve(toRef);
    const r = await c.forwardMessages(to, { messages: ids.map(Number), fromPeer: from, silent, dropAuthor });
    return { ok: true, to: serializeEntity(to), forwarded: r.flat(2).filter((m) => m && m.id).map((m) => serializeMessage(m)) };
  }

  async react(ref, messageId, emoji, { big = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const reaction = emoji ? [new Api.ReactionEmoji({ emoticon: emoji })] : [];
    await c.invoke(new Api.messages.SendReaction({ peer: e, msgId: Number(messageId), reaction, big, addToRecent: true }));
    return { ok: true, messageId: Number(messageId), reaction: emoji || null };
  }

  async pin(ref, messageId, { notify = false, unpin = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (unpin) await c.unpinMessage(e, Number(messageId));
    else await c.pinMessage(e, Number(messageId), { notify });
    return { ok: true, messageId: Number(messageId), pinned: !unpin };
  }

  async markRead(ref, { maxId = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.markAsRead(e, maxId ? Number(maxId) : undefined, { clearMentions: true });
    return { ok: true };
  }

  async setTyping(ref, { action = "typing" } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const map = { typing: Api.SendMessageTypingAction, cancel: Api.SendMessageCancelAction, record_voice: Api.SendMessageRecordAudioAction, upload_photo: Api.SendMessageUploadPhotoAction, upload_document: Api.SendMessageUploadDocumentAction };
    const A = map[action] || Api.SendMessageTypingAction;
    await c.invoke(new Api.messages.SetTyping({ peer: e, action: A.name === "SendMessageUploadPhotoAction" || A.name === "SendMessageUploadDocumentAction" ? new A({ progress: 0 }) : new A() }));
    return { ok: true, action };
  }

  async mute(ref, { hours = null, forever = false, unmute = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    let muteUntil = 0;
    if (!unmute) muteUntil = forever ? 2147483647 : Math.floor(Date.now() / 1000) + Math.round((hours || 8) * 3600);
    await c.invoke(new Api.account.UpdateNotifySettings({ peer: new Api.InputNotifyPeer({ peer: await c.getInputEntity(e) }), settings: new Api.InputPeerNotifySettings({ muteUntil }) }));
    return { ok: true, mutedUntil: muteUntil ? iso(muteUntil) : null };
  }

  async archive(ref, { unarchive = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.folders.EditPeerFolders({ folderPeers: [new Api.InputFolderPeer({ peer: await c.getInputEntity(e), folderId: unarchive ? 0 : 1 })] }));
    return { ok: true, archived: !unarchive };
  }

  async pinDialog(ref, { unpin = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.ToggleDialogPin({ pinned: !unpin, peer: new Api.InputDialogPeer({ peer: await c.getInputEntity(e) }) }));
    return { ok: true, pinned: !unpin };
  }

  async joinChat(linkOrUsername) {
    const c = await this.ensureAuthorized();
    const s = String(linkOrUsername).trim();
    const inv = s.match(/(?:t\.me\/(?:joinchat\/|\+)|^\+)([A-Za-z0-9_-]{10,})/);
    if (inv) {
      const r = await c.invoke(new Api.messages.ImportChatInvite({ hash: inv[1] }));
      return { ok: true, joined: (r.chats || []).map((x) => serializeEntity(x)) };
    }
    const e = await this.resolve(s);
    const r = await c.invoke(new Api.channels.JoinChannel({ channel: e }));
    return { ok: true, joined: (r.chats || []).map((x) => serializeEntity(x)) };
  }

  async blockUser(ref, { unblock = false } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (!(e instanceof Api.User)) throw new Error("Only users can be blocked");
    await c.invoke(unblock ? new Api.contacts.Unblock({ id: e }) : new Api.contacts.Block({ id: e }));
    return { ok: true, blocked: !unblock, user: serializeEntity(e) };
  }

  async addContact(ref, { firstName, lastName = "", phone = "" } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (!(e instanceof Api.User)) throw new Error("Only users can be added as contacts");
    await c.invoke(new Api.contacts.AddContact({ id: e, firstName: firstName || e.firstName || "", lastName, phone: phone || e.phone || "", addPhonePrivacyException: false }));
    return { ok: true, user: serializeEntity(e) };
  }

  async updateProfile({ firstName, lastName, bio } = {}) {
    const c = await this.ensureAuthorized();
    const params = {};
    if (firstName !== undefined) params.firstName = firstName;
    if (lastName !== undefined) params.lastName = lastName;
    if (bio !== undefined) params.about = bio;
    const u = await c.invoke(new Api.account.UpdateProfile(params));
    return { ok: true, me: serializeEntity(u, { full: true }) };
  }

  async setOnline(online) {
    const c = await this.ensureAuthorized();
    await c.invoke(new Api.account.UpdateStatus({ offline: !online }));
    return { ok: true, online: !!online };
  }

  async sendPoll(ref, question, answers, { anonymous = true, multiple = false, quiz = false, correctIndex = null } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const poll = new Api.Poll({
      id: helpers.generateRandomBigInt(),
      publicVoters: !anonymous,
      multipleChoice: multiple,
      quiz,
      question: new Api.TextWithEntities({ text: question, entities: [] }),
      answers: answers.map((t, i) => new Api.PollAnswer({ text: new Api.TextWithEntities({ text: t, entities: [] }), option: Buffer.from([i]) })),
    });
    const media = new Api.InputMediaPoll({ poll, correctAnswers: quiz && correctIndex !== null ? [Buffer.from([Number(correctIndex)])] : undefined });
    const m = await c.sendMessage(e, { file: media, message: "" });
    return { ok: true, message: serializeMessage(m) };
  }

  async vote(ref, messageId, optionIndexes) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    await c.invoke(new Api.messages.SendVote({ peer: e, msgId: Number(messageId), options: optionIndexes.map((i) => Buffer.from([Number(i)])) }));
    return { ok: true };
  }

  async createGroup(title, memberRefs = []) {
    const c = await this.ensureAuthorized();
    const users = [];
    for (const r of memberRefs) users.push(await this.resolve(r));
    const r = await c.invoke(new Api.messages.CreateChat({ title, users }));
    const upd = r.updates || r;
    return { ok: true, chats: (upd.chats || []).map((x) => serializeEntity(x)) };
  }

  // Raw escape hatch, READ-ONLY: only Get*/Search*/Check*/Resolve*/Export(Invite)? no — strictly query-style methods.
  async rawInvoke(namespace, method, params) {
    const c = await this.ensureAuthorized();
    if (!/^(Get|Search|Check|Resolve|Load)[A-Za-z]*$/.test(method)) throw new Error("tg_raw is read-only: only Get*/Search*/Check*/Resolve*/Load* methods are allowed.");
    const ns = namespace ? Api[namespace] : Api;
    const Req = ns?.[method];
    if (!Req) throw new Error(`Unknown method ${namespace ? namespace + "." : ""}${method}`);
    const p = { ...(params || {}) };
    for (const k of ["peer", "channel", "id", "user", "userId", "fromPeer", "toPeer"]) {
      if (typeof p[k] === "string" && !/^\d+$/.test(p[k])) {
        try { p[k] = await c.getInputEntity(await this.resolve(p[k])); } catch {}
      }
    }
    return await c.invoke(new Req(p));
  }
}

export { rpcMessage };
