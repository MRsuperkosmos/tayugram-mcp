// AyuGram Desktop extras: everything that lives on disk next to AyuGram.exe.
//  - ayu_settings.json (ghost mode, deleted/edited marks, etc.)
//  - tdata/ayudata.db  (SQLite: DeletedMessage / EditedMessage archive that
//    AyuGram keeps when "save deleted/edited messages" is on)
//  - launching / focusing the app and opening chats via tg:// deep links
// Read-only against the database: we open it with SQLite's readOnly flag and,
// if the running app holds a lock, fall back to a temp copy.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { execFile } from "node:child_process";
import { findAyuGramDir, DATA_DIR, ensureDataDir } from "./config.js";

// node:sqlite is only used by the AyuGram archive tools and is available on
// Node 24+ (or Node 22.5+ with --experimental-sqlite). Load it lazily/guarded so
// the server and all cross-platform tg_* tools still start where it is missing.
let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import("node:sqlite"));
} catch {
  /* node:sqlite unavailable — only ayu_* DB tools are affected */
}

const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);

export class Ayu {
  constructor() {
    this.dir = findAyuGramDir();
    this._db = null;
    this._dbPath = null;
    this._nameCache = new Map();
  }

  requireDir() {
    if (!this.dir) this.dir = findAyuGramDir();
    if (!this.dir) throw new Error("AyuGram folder not found. Set AYUGRAM_DIR to the folder containing AyuGram.exe and tdata/.");
    return this.dir;
  }

  exePath() {
    return path.join(this.requireDir(), "AyuGram.exe");
  }

  async isRunning() {
    return new Promise((resolve) => {
      execFile("tasklist", ["/FI", "IMAGENAME eq AyuGram.exe", "/FO", "CSV", "/NH"], { windowsHide: true }, (err, out) => {
        if (err) return resolve(null);
        const m = String(out).match(/"AyuGram\.exe","(\d+)"/);
        resolve(m ? Number(m[1]) : false);
      });
    });
  }

  version() {
    const dir = this.requireDir();
    for (const f of ["log.txt", "log_start0.txt", "log_start1.txt"]) {
      try {
        const head = fs.readFileSync(path.join(dir, f), "utf8").slice(0, 2000);
        const m = head.match(/Launched version: (\d+)/);
        if (m) {
          const v = Number(m[1]);
          return { raw: v, text: `${Math.floor(v / 1e6)}.${Math.floor((v % 1e6) / 1000)}.${v % 1000}` };
        }
      } catch {}
    }
    return null;
  }

  async status() {
    const dir = this.dir || findAyuGramDir();
    if (!dir) return { found: false, hint: "Set AYUGRAM_DIR to the AyuGram folder." };
    this.dir = dir;
    const tdata = path.join(dir, "tdata");
    const accounts = fs.readdirSync(tdata).filter((n) => /^user_data(#\d+)?$/.test(n)).length;
    const dbPath = path.join(tdata, "ayudata.db");
    const dbStat = fs.existsSync(dbPath) ? fs.statSync(dbPath) : null;
    const pid = await this.isRunning();
    let settings = null;
    try {
      settings = this.settings();
    } catch {}
    let counts = null;
    try {
      counts = this.stats();
    } catch (e) {
      counts = { error: e.message };
    }
    return {
      found: true,
      dir,
      exe: fs.existsSync(path.join(dir, "AyuGram.exe")),
      running: pid ? true : false,
      pid: pid || null,
      version: this.version(),
      accounts,
      database: dbStat ? { path: dbPath, bytes: dbStat.size, modified: dbStat.mtime.toISOString(), ...counts } : null,
      archiving: settings ? { saveDeletedMessages: settings.saveDeletedMessages, saveMessagesHistory: settings.saveMessagesHistory, saveForBots: settings.saveForBots, deletedMark: settings.deletedMark, editedMark: settings.editedMark } : null,
      ghostMode: settings ? { useGlobalGhostMode: settings.useGlobalGhostMode, ...(settings.ghostModeSettings?.["0"] || {}) } : null,
    };
  }

  settings() {
    const p = path.join(this.requireDir(), "tdata", "ayu_settings.json");
    return JSON.parse(fs.readFileSync(p, "utf8"));
  }

  // ----- database -----

  db() {
    if (!DatabaseSync) throw new Error("AyuGram archive tools need Node's built-in SQLite. Run on Node 24+ (or Node 22.5+ with --experimental-sqlite). Current: " + process.version + ".");
    const src = path.join(this.requireDir(), "tdata", "ayudata.db");
    if (!fs.existsSync(src)) throw new Error("ayudata.db not found at " + src);
    const mtime = fs.statSync(src).mtimeMs;
    if (this._db && this._dbPath === src && this._dbMtime === mtime) return this._db;
    if (this._db) {
      try { this._db.close(); } catch {}
      this._db = null;
    }
    try {
      this._db = new DatabaseSync(src, { readOnly: true });
      this._db.prepare("select count(*) c from sqlite_master").get(); // probe the lock
      this._dbPath = src;
    } catch {
      ensureDataDir();
      const copy = path.join(DATA_DIR, "ayudata-copy.db");
      fs.copyFileSync(src, copy);
      this._db = new DatabaseSync(copy, { readOnly: true });
      this._dbPath = src;
      this._dbCopy = true;
    }
    this._dbMtime = mtime;
    return this._db;
  }

  stats() {
    const db = this.db();
    const del = db.prepare("select count(*) c, min(date) mn, max(date) mx from DeletedMessage").get();
    const ed = db.prepare("select count(*) c, min(date) mn, max(date) mx from EditedMessage").get();
    const accounts = db.prepare("select userId, count(*) c from DeletedMessage group by userId").all();
    return {
      deletedMessages: Number(del.c),
      deletedRange: del.c ? [iso(Number(del.mn)), iso(Number(del.mx))] : null,
      editedMessages: Number(ed.c),
      editedRange: ed.c ? [iso(Number(ed.mn)), iso(Number(ed.mx))] : null,
      accountsInDb: accounts.map((a) => ({ accountUserId: String(a.userId), deleted: Number(a.c) })),
      usingTempCopy: !!this._dbCopy,
    };
  }

  static _where({ dialogId, peerId, fromId, accountId, since, until, text, topicId, minMessageId, messageId }) {
    const w = [];
    const p = [];
    if (dialogId !== undefined && dialogId !== null) { w.push("(dialogId = ? OR peerId = ?)"); p.push(Number(dialogId), Math.abs(Number(String(dialogId).replace(/^-100/, "-")))); }
    if (peerId !== undefined && peerId !== null) { w.push("peerId = ?"); p.push(Math.abs(Number(String(peerId).replace(/^-100/, "")))); }
    if (fromId !== undefined && fromId !== null) { w.push("fromId = ?"); p.push(Number(fromId)); }
    if (accountId !== undefined && accountId !== null) { w.push("userId = ?"); p.push(Number(accountId)); }
    if (topicId !== undefined && topicId !== null) { w.push("topicId = ?"); p.push(Number(topicId)); }
    if (minMessageId) { w.push("messageId >= ?"); p.push(Number(minMessageId)); }
    if (messageId !== undefined && messageId !== null) { w.push("messageId = ?"); p.push(Number(messageId)); }
    if (since) { w.push("date >= ?"); p.push(Math.floor(new Date(since).getTime() / 1000)); }
    if (until) { w.push("date <= ?"); p.push(Math.floor(new Date(until).getTime() / 1000)); }
    if (text) { w.push("text LIKE ? COLLATE NOCASE"); p.push(`%${text}%`); }
    return { sql: w.length ? " WHERE " + w.join(" AND ") : "", params: p };
  }

  static _row(r, kind) {
    const out = {
      kind,
      accountUserId: String(r.userId),
      dialogId: String(r.dialogId),
      peerId: String(r.peerId),
      fromId: String(r.fromId),
      messageId: Number(r.messageId),
      date: iso(Number(r.date)),
      text: r.text,
    };
    if (kind === "deleted") out.deletedAt = iso(Number(r.entityCreateDate));
    else { out.editedAt = iso(Number(r.editDate) || Number(r.entityCreateDate)); out.archivedAt = iso(Number(r.entityCreateDate)); }
    if (Number(r.topicId)) out.topicId = Number(r.topicId);
    if (Number(r.replyMessageId)) out.replyToMsgId = Number(r.replyMessageId);
    if (Number(r.groupedId)) out.groupedId = String(r.groupedId);
    if (Number(r.fwdFromId) || r.fwdName) out.forwardedFrom = { fromId: String(r.fwdFromId), name: r.fwdName || undefined, postAuthor: r.fwdPostAuthor || undefined, date: iso(Number(r.fwdDate)) };
    if (r.mediaPath && r.mediaPath !== "/") out.mediaPath = r.mediaPath;
    if (r.mimeType) out.mime = r.mimeType;
    if (Number(r.documentType)) out.documentType = Number(r.documentType);
    if (Number(r.views) > 0) out.views = Number(r.views);
    return out;
  }

  query(kind, filters = {}, { limit = 50, offset = 0, order = "desc" } = {}) {
    const table = kind === "edited" ? "EditedMessage" : "DeletedMessage";
    const db = this.db();
    const { sql, params } = Ayu._where(filters);
    const cols = "fakeId,userId,dialogId,groupedId,peerId,fromId,topicId,messageId,date,editDate,views,fwdFromId,fwdName,fwdDate,fwdPostAuthor,replyMessageId,entityCreateDate,text,mediaPath,documentType,mimeType";
    const dir = order === "asc" ? "ASC" : "DESC";
    const rows = db.prepare(`SELECT ${cols} FROM ${table}${sql} ORDER BY fakeId ${dir} LIMIT ? OFFSET ?`).all(...params, Number(limit), Number(offset));
    const total = Number(db.prepare(`SELECT count(*) c FROM ${table}${sql}`).get(...params).c);
    return { kind, total, count: rows.length, offset, rows: rows.map((r) => Ayu._row(r, kind)) };
  }

  /** Which chats have the most archived deleted/edited messages. */
  topDialogs(kind = "deleted", { limit = 30, accountId = null } = {}) {
    const table = kind === "edited" ? "EditedMessage" : "DeletedMessage";
    const db = this.db();
    const w = accountId ? " WHERE userId = ?" : "";
    const p = accountId ? [Number(accountId)] : [];
    const rows = db.prepare(`SELECT dialogId, peerId, count(*) c, max(date) last FROM ${table}${w} GROUP BY dialogId ORDER BY c DESC LIMIT ?`).all(...p, Number(limit));
    return { kind, dialogs: rows.map((r) => ({ dialogId: String(r.dialogId), peerId: String(r.peerId), count: Number(r.c), lastDate: iso(Number(r.last)) })) };
  }

  /** Map AyuGram dialogId/peerId to a GramJS-style chat id guess list. */
  static tgIdCandidates(dialogId) {
    const n = String(dialogId);
    if (!n.startsWith("-")) return [n];
    const abs = n.slice(1);
    return ["-100" + abs, "-" + abs];
  }

  /** Best-effort name resolution through the live Telegram client. */
  async resolveNames(rows, tg) {
    if (!tg) return rows;
    const ids = new Set();
    for (const r of rows) {
      ids.add(r.dialogId);
      ids.add(r.fromId);
      if (r.forwardedFrom?.fromId && r.forwardedFrom.fromId !== "0") ids.add(r.forwardedFrom.fromId);
    }
    for (const id of ids) {
      if (this._nameCache.has(id) || id === "0") continue;
      let name = null;
      for (const cand of Ayu.tgIdCandidates(id)) {
        try {
          const e = await tg.resolve(cand);
          name = (await import("./tg.js")).serializeEntity(e).title;
          if (name) break;
        } catch {}
      }
      this._nameCache.set(id, name);
    }
    for (const r of rows) {
      r.dialog = this._nameCache.get(r.dialogId) || undefined;
      r.from = this._nameCache.get(r.fromId) || undefined;
      if (r.forwardedFrom) r.forwardedFrom.name = r.forwardedFrom.name || this._nameCache.get(r.forwardedFrom.fromId) || undefined;
    }
    return rows;
  }

  /** Full-text search across deleted + edited archives combined. */
  search(text, { limit = 50, dialogId = null, accountId = null } = {}) {
    const del = this.query("deleted", { text, dialogId, accountId }, { limit, order: "desc" });
    const ed = this.query("edited", { text, dialogId, accountId }, { limit, order: "desc" });
    const merged = [...del.rows, ...ed.rows].sort((a, b) => (b.date > a.date ? 1 : -1)).slice(0, limit);
    return { query: text, deletedTotal: del.total, editedTotal: ed.total, count: merged.length, rows: merged };
  }

  /** Merged newest-first timeline of both archives. */
  timeline({ limit = 50, dialogId = null, accountId = null, since = null } = {}) {
    const del = this.query("deleted", { dialogId, accountId, since }, { limit, order: "desc" });
    const ed = this.query("edited", { dialogId, accountId, since }, { limit, order: "desc" });
    const merged = [...del.rows, ...ed.rows].sort((a, b) => (b.date > a.date ? 1 : -1)).slice(0, limit);
    return { count: merged.length, rows: merged };
  }

  /** Deleted messages that carried media (AyuGram may have saved the file at mediaPath). */
  deletedMedia({ dialogId = null, accountId = null, limit = 50 } = {}) {
    const db = this.db();
    const { sql, params } = Ayu._where({ dialogId, accountId });
    const where = sql ? sql + ' AND mediaPath != "/" AND mediaPath != ""' : ' WHERE mediaPath != "/" AND mediaPath != ""';
    const rows = db.prepare(`SELECT userId,dialogId,peerId,fromId,topicId,messageId,date,editDate,views,fwdFromId,fwdName,fwdDate,fwdPostAuthor,replyMessageId,groupedId,entityCreateDate,text,mediaPath,documentType,mimeType FROM DeletedMessage${where} ORDER BY fakeId DESC LIMIT ?`).all(...params, Number(limit));
    return { count: rows.length, rows: rows.map((r) => Ayu._row(r, "deleted")) };
  }

  /** Per-day deletion counts for a dialog (or everything). */
  deletionsByDay({ dialogId = null, accountId = null, days = 30 } = {}) {
    const db = this.db();
    const { sql, params } = Ayu._where({ dialogId, accountId });
    const rows = db.prepare(`SELECT date FROM DeletedMessage${sql} ORDER BY fakeId DESC LIMIT 20000`).all(...params);
    const buckets = {};
    for (const r of rows) {
      const d = new Date(Number(r.date) * 1000).toISOString().slice(0, 10);
      buckets[d] = (buckets[d] || 0) + 1;
    }
    const sorted = Object.entries(buckets).sort((a, b) => (b[0] > a[0] ? 1 : -1)).slice(0, days);
    return { days: sorted.map(([day, count]) => ({ day, count })) };
  }

  /** Who deletes the most messages in a dialog. */
  topDeleters({ dialogId = null, accountId = null, limit = 20 } = {}) {
    const db = this.db();
    const { sql, params } = Ayu._where({ dialogId, accountId });
    const rows = db.prepare(`SELECT fromId, count(*) c, max(date) last FROM DeletedMessage${sql} GROUP BY fromId ORDER BY c DESC LIMIT ?`).all(...params, Number(limit));
    return { people: rows.map((r) => ({ fromId: String(r.fromId), count: Number(r.c), lastDate: iso(Number(r.last)) })) };
  }

  // ----- app control -----

  _spawn(args) {
    const exe = this.exePath();
    if (!fs.existsSync(exe)) throw new Error("AyuGram.exe not found at " + exe);
    const child = spawn(exe, args, { cwd: path.dirname(exe), detached: true, stdio: "ignore", windowsHide: false });
    child.unref();
    return exe;
  }

  launch() {
    const exe = this._spawn([]);
    return { ok: true, launched: exe, note: "If AyuGram was already running, its window was brought to front instead." };
  }

  /** Open a chat in the AyuGram window through a tg:// deep link. */
  openChat({ username = null, userId = null, channelId = null, messageId = null, url = null, phone = null } = {}) {
    let link = url;
    if (!link) {
      if (username) link = `tg://resolve?domain=${String(username).replace(/^@/, "")}${messageId ? `&post=${messageId}` : ""}`;
      else if (phone) link = `tg://resolve?phone=${String(phone).replace(/^\+/, "")}`;
      else if (channelId) {
        const ch = String(channelId).replace(/^-100/, "").replace(/^-/, "");
        link = `tg://privatepost?channel=${ch}${messageId ? `&post=${messageId}` : ""}`;
      } else if (userId) link = `tg://user?id=${String(userId)}`;
    }
    if (!link) throw new Error("Give one of: username, phone, channelId (+messageId), userId, or a full tg:// / https://t.me URL");
    if (/^https?:\/\/t\.me\//i.test(link)) link = link.replace(/^https?:\/\/t\.me\//i, "tg://resolve?domain=").replace(/\/(\d+)$/, "&post=$1");
    this._spawn(["--", link]);
    return { ok: true, link };
  }
}
