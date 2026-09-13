// Extra AyuGram-archive tools built on the ayu instance (passed as 2nd mixin arg).
// Read-only against ayudata.db plus one export-to-file helper.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { S, obj } from "./tooldef.js";
import { ayuDownloadsDir } from "./config.js";

const LOGS = () => {
  for (const c of [path.join(os.homedir(), "Desktop", "телеграм чаты LOGS"), ayuDownloadsDir(), path.join(os.homedir(), "Downloads", "telegram-mcp")]) if (c) return c;
  return path.join(os.homedir(), "Downloads");
};

export const methods = {}; // nothing added to TgClient

const T = (name, description, inputSchema, run) => ({ name, description, inputSchema, run, mutating: false });

export const tools = (tg, ayu) => [
  T("ayu_search", "Full-text search across BOTH deleted and edited archives (AyuGram local DB). Optional dialog/account filter.", obj({ text: S("string"), limit: S("number"), dialogId: S("string"), accountId: S("string"), resolveNames: S("boolean") }, ["text"]), async (a) => {
    const r = ayu.search(a.text, { limit: a.limit || 50, dialogId: a.dialogId || null, accountId: a.accountId || null });
    if (a.resolveNames) await ayu.resolveNames(r.rows, tg);
    return r;
  }),
  T("ayu_timeline", "Merged newest-first timeline of deleted + edited messages (optionally one dialog/account/since date).", obj({ limit: S("number"), dialogId: S("string"), accountId: S("string"), since: S("string"), resolveNames: S("boolean") }), async (a) => {
    const r = ayu.timeline({ limit: a.limit || 50, dialogId: a.dialogId || null, accountId: a.accountId || null, since: a.since || null });
    if (a.resolveNames) await ayu.resolveNames(r.rows, tg);
    return r;
  }),
  T("ayu_deleted_media", "Deleted messages that carried media; mediaPath is set if AyuGram saved the file locally.", obj({ dialogId: S("string"), accountId: S("string"), limit: S("number"), resolveNames: S("boolean") }), async (a) => {
    const r = ayu.deletedMedia({ dialogId: a.dialogId || null, accountId: a.accountId || null, limit: a.limit || 50 });
    if (a.resolveNames) await ayu.resolveNames(r.rows, tg);
    return r;
  }),
  T("ayu_deletions_by_day", "How many messages were deleted per day (last N days), for a dialog or everything.", obj({ dialogId: S("string"), accountId: S("string"), days: S("number") }), (a) => ayu.deletionsByDay({ dialogId: a.dialogId || null, accountId: a.accountId || null, days: a.days || 30 })),
  T("ayu_top_deleters", "Who deleted the most messages (by sender id) in a dialog or overall.", obj({ dialogId: S("string"), accountId: S("string"), limit: S("number"), resolveNames: S("boolean") }), async (a) => {
    const r = ayu.topDeleters({ dialogId: a.dialogId || null, accountId: a.accountId || null, limit: a.limit || 20 });
    if (a.resolveNames) {
      const rows = r.people.map((p) => ({ dialogId: p.fromId, fromId: p.fromId }));
      await ayu.resolveNames(rows, tg);
      r.people.forEach((p, i) => (p.name = rows[i].from || rows[i].dialog));
    }
    return r;
  }),
  T("ayu_export_dialog", "Export all archived deleted + edited messages of a dialog to a JSON file in your Telegram LOGS folder.", obj({ dialogId: S("string"), fileName: S("string"), resolveNames: S("boolean") }, ["dialogId"]), async (a) => {
    const del = ayu.query("deleted", { dialogId: a.dialogId }, { limit: 100000, order: "asc" });
    const ed = ayu.query("edited", { dialogId: a.dialogId }, { limit: 100000, order: "asc" });
    if (a.resolveNames) { await ayu.resolveNames(del.rows, tg); await ayu.resolveNames(ed.rows, tg); }
    const dir = LOGS();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, a.fileName || `ayu_dialog_${String(a.dialogId).replace(/[^\d-]/g, "")}.json`);
    fs.writeFileSync(file, JSON.stringify({ dialogId: a.dialogId, deleted: del.rows, edited: ed.rows }, null, 2), "utf8");
    return { savedTo: file, deleted: del.total, edited: ed.total };
  }),
  T("ayu_open_deleted", "Open the chat of an archived message in the AyuGram window (via tg:// deep link) so you can see context.", obj({ dialogId: S("string"), messageId: S("number") }, ["dialogId"]), (a) => {
    const id = String(a.dialogId);
    if (id.startsWith("-")) return ayu.openChat({ channelId: id, messageId: a.messageId });
    return ayu.openChat({ userId: id });
  }),
];
