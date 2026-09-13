// Live test of tg-messages.js tools. Writes only to Saved Messages; every
// message created here is deleted at the end.
import { callTool, tg } from "./src/tools.js";
process.removeAllListeners("warning");
const J = (r) => { try { return JSON.parse(r.text); } catch { return r.text; } };
let fails = 0;
const created = [];
const step = async (name, tool, args, check, max = 220) => {
  const r = await callTool(tool, args);
  const o = J(r);
  const ok = r.ok && (!check || check(o));
  if (!ok) fails++;
  if (o?.message?.id) created.push(o.message.id);
  if (Array.isArray(o?.messages) && tool.startsWith("tg_send")) for (const m of o.messages) if (m.id) created.push(m.id);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${r.text.replace(/\s+/g, " ").slice(0, max)}`);
  return o;
};
// All targets are env-configurable so this file carries no personal data.
if (process.env.TG_ACCOUNT) await callTool("tg_use_account", { userId: process.env.TG_ACCOUNT });
const IMG1 = process.env.TG_TEST_IMG || "";        // local image path; image steps skipped if empty
const IMG2 = process.env.TG_TEST_IMG2 || IMG1;      // second image for album tests
const VIDEO = process.env.TG_TEST_VIDEO || "";      // local .mp4 for video-note test; skipped if empty
const CH = process.env.TG_TEST_CHANNEL || "@telegram";   // a public broadcast channel
const SG = process.env.TG_TEST_GROUP || CH;              // a group/supergroup you are in
const TEST_OUT = process.env.TG_TEST_OUT || "./.mcp-test-out";
const tolerant = (o) => true; // API-restricted targets: just assert the call returned

await step("sticker_set", "tg_sticker_set", { set: "AnimatedEmojies" }, (o) => o.stickers?.length > 0);
await step("send_sticker by emoji", "tg_send_sticker", { chat: "me", set: "AnimatedEmojies", emoji: "👍" }, (o) => o.message?.media?.type === "sticker");
await step("send_dice", "tg_send_dice", { chat: "me", emoji: "🎲" }, (o) => o.value >= 1);
await step("send_location", "tg_send_location", { chat: "me", lat: 52.37, long: 4.89, title: "[MCP-TEST] Amsterdam" }, (o) => o.message?.media?.type === "venue");
await step("send_contact", "tg_send_contact", { chat: "me", phone: "+10000000000", firstName: "[MCP-TEST]" }, (o) => o.message?.media?.type === "contact");
if (IMG1) await step("send_album", "tg_send_album", { chat: "me", filePaths: [IMG1, IMG2], caption: "[MCP-TEST] album" }, (o) => o.count === 2);
const base = await step("send base", "tg_send_message", { chat: "me", text: "[MCP-TEST] base message for quote and thread" }, (o) => o.message?.id);
await step("reply_with_quote", "tg_reply_with_quote", { chat: "me", messageId: base.message.id, text: "[MCP-TEST] quoted", quoteText: "quote and thread" }, (o) => o.message?.replyToMsgId === base.message.id);
const when = new Date(Date.now() + 20 * 60 * 1000).toISOString();
await step("schedule", "tg_send_message", { chat: "me", text: "[MCP-TEST] scheduled", scheduleAt: when }, (o) => o.ok);
const sched = await step("list_scheduled", "tg_list_scheduled", { chat: "me" }, (o) => o.count >= 1);
const sid = sched.messages?.find((m) => /MCP-TEST/.test(m.text))?.id;
await step("edit_scheduled", "tg_edit_scheduled", { chat: "me", id: sid, text: "[MCP-TEST] scheduled edited" }, (o) => o.ok);
await step("delete_scheduled", "tg_delete_scheduled", { chat: "me", ids: [sid] }, (o) => o.ok);
await step("list_scheduled after", "tg_list_scheduled", { chat: "me" }, (o) => !o.messages.some((m) => m.id === sid));
const chRead = await step("read channel", "tg_read_messages", { chat: CH, limit: 3 }, (o) => o.messages?.length > 0, 150);
const chId = chRead.messages?.at(-1)?.id;
await step("message_link", "tg_message_link", { chat: CH, messageId: chId }, (o) => o.link);
const sgRead = await callTool("tg_read_messages", { chat: SG, limit: 3 }).then(J);
const sgId = sgRead.messages?.at(-1)?.id;
await step("reactions_list supergroup", "tg_reactions_list", { chat: SG, messageId: sgId }, (o) => "count" in o);
await step("translate text", "tg_translate", { text: "Привет, как дела?", toLang: "en" }, (o) => /how/i.test(o.translations?.[0] || ""));
await step("translate msg", "tg_translate", { chat: "me", messageIds: [base.message.id], toLang: "de" }, (o) => o.translations?.length === 1);
await step("get_replies supergroup", "tg_get_replies", { chat: SG, messageId: sgId }, tolerant, 150).catch(() => {});
await step("search_counters supergroup", "tg_search_counters", { chat: SG }, (o) => o.counts, 150);
await step("save_draft", "tg_save_draft", { chat: "me", text: "[MCP-TEST] draft" }, (o) => o.ok);
await step("list_drafts", "tg_list_drafts", {}, (o) => o.drafts?.some((d) => /MCP-TEST/.test(d.text)));
await step("clear_draft", "tg_clear_draft", { chat: "me" }, (o) => o.ok);
await step("search_counters", "tg_search_counters", { chat: "me" }, (o) => typeof o.counts?.photos === "number");
await step("messages_around_date", "tg_messages_around_date", { chat: "me", date: "2026-09-01T00:00:00Z", limit: 3 }, (o) => o.count > 0);
await step("unread_mentions", "tg_unread_mentions", { chat: "me" }, (o) => "count" in o);
await step("unread_reactions", "tg_unread_reactions", { chat: "me" }, (o) => "count" in o);
await step("read_mentions_reactions", "tg_read_mentions_reactions", { chat: "me" }, (o) => o.ok);
await step("mark_unread", "tg_mark_unread", { chat: "me" }, (o) => o.unread === true);
await step("mark_unread off", "tg_mark_unread", { chat: "me", unread: false }, (o) => o.unread === false);
const poll = await step("send_poll public", "tg_send_poll", { chat: "me", question: "[MCP-TEST] poll", answers: ["x", "y"], anonymous: false }, (o) => o.message?.media?.type === "poll");
const pid = poll.message?.id;
if (pid) {
  await step("vote", "tg_vote", { chat: "me", messageId: pid, options: [1] }, (o) => o.ok);
  await step("poll_results", "tg_poll_results", { chat: "me", messageId: pid }, (o) => o.totalVoters === 1);
  await step("poll_votes", "tg_poll_votes", { chat: "me", messageId: pid }, (o) => o.count === 1);
  await step("retract_vote", "tg_retract_vote", { chat: "me", messageId: pid }, (o) => o.ok);
  await step("close_poll", "tg_close_poll", { chat: "me", messageId: pid }, (o) => o.closed);
}
await step("bot_info", "tg_bot_info", { bot: "@BotFather" }, (o) => o.commands?.length > 0);
const inl = await step("inline_query @gif", "tg_inline_query", { bot: "@gif", query: "cat", chat: "me" }, (o) => o.results?.length > 0);
if (inl.results?.[0]) await step("send_inline_result", "tg_send_inline_result", { chat: "me", queryId: inl.queryId, resultId: inl.results[0].id }, (o) => o.message?.id);
await step("message_views", "tg_message_views", { chat: CH, ids: [chId] }, (o) => o.views?.[0]);
await step("available_reactions global", "tg_available_reactions", {}, (o) => o.count > 5);
await step("available_reactions chat", "tg_available_reactions", { chat: CH }, (o) => o.mode);
await step("recent_reactions", "tg_recent_reactions", {}, (o) => Array.isArray(o.reactions));
await step("saved_dialogs", "tg_saved_dialogs", { limit: 5 }, (o) => "count" in o);
await step("saved_history", "tg_saved_history", { chat: "me", limit: 3 }, (o) => "count" in o);
await step("saved_tags", "tg_saved_tags", {}, (o) => Array.isArray(o.tags));
await step("download_all_media", "tg_download_all_media", { chat: "me", filter: "photos", limit: 2, outDir: TEST_OUT }, (o) => o.count >= 0);
if (IMG1) await step("send_view_once", "tg_send_view_once", { chat: "me", filePath: IMG1, caption: "[MCP-TEST] view once" }, (o) => o.message?.id);
await step("get_buttons (no buttons)", "tg_get_buttons", { chat: "me", messageId: base.message.id }, (o) => Array.isArray(o.buttons));
if (VIDEO) await step("send_video_note", "tg_send_video_note", { chat: "me", filePath: VIDEO }, (o) => o.message?.id, 200);

const ids = [...new Set(created)];
await step("cleanup delete created", "tg_delete_messages", { chat: "me", ids }, (o) => o.ok);
console.log(fails ? `\n${fails} FAILED` : "\nALL MESSAGES TESTS OK");
try { await tg.client?.disconnect(); } catch {}
process.exit(fails ? 1 : 0);
