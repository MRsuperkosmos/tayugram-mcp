// Live smoke test of the base tg_* tools. Reads on real chats, writes ONLY to
// Saved Messages ("me") with messages tagged [MCP-TEST], which are deleted at
// the end. Never touches other people's messages.
import { callTool, tg } from "./src/tools.js";
process.removeAllListeners("warning");
const J = (r) => { try { return JSON.parse(r.text); } catch { return r.text; } };
// Configure targets via env so the test carries no personal data.
const TEST_USER = process.env.TG_TEST_USER || "@telegram"; // any public user/channel to resolve
const TEST_IMG = process.env.TG_TEST_IMG || ""; // path to a local image; media steps skipped if empty
const TEST_OUT = process.env.TG_TEST_OUT || "./.mcp-test-out";
let fails = 0;
const step = async (name, tool, args, check, max = 300) => {
  const r = await callTool(tool, args);
  const ok = r.ok && (!check || check(J(r)));
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${r.text.replace(/\s+/g, " ").slice(0, max)}`);
  return J(r);
};

await step("list_dialogs", "tg_list_dialogs", { limit: 5 }, (o) => o.dialogs?.length > 0, 400);
await step("list_unread", "tg_list_unread", { limit: 3 }, (o) => "count" in o, 300);
await step("find_chat", "tg_find_chat", { query: TEST_USER.replace(/^@/, "") }, (o) => o.local?.length + o.global?.length >= 0, 400);
await step("get_chat user", "tg_get_chat", { chat: TEST_USER }, (o) => o.id, 400);
await step("get_chat me", "tg_get_chat", { chat: "me" }, (o) => o.id && o.kind === "user", 200);
await step("read_messages me", "tg_read_messages", { chat: "me", limit: 3 }, (o) => Array.isArray(o.messages), 400);
await step("search_global", "tg_search_global", { query: "привет", limit: 2 }, (o) => "count" in o, 300);
await step("list_contacts", "tg_list_contacts", {}, (o) => o.count >= 0, 200);
await step("list_folders", "tg_list_folders", {}, (o) => Array.isArray(o.folders), 400);
await step("list_dialogs kind=channel", "tg_list_dialogs", { limit: 3, kind: "channel" }, (o) => o.dialogs, 300);
await step("read_messages filter=photos", "tg_read_messages", { chat: "me", limit: 2, filter: "photos" }, (o) => o.messages, 300);
await step("raw GetState", "tg_raw", { namespace: "updates", method: "GetState" }, (o) => o.pts || o._, 200);
await step("raw blocked write", "tg_raw", { namespace: "messages", method: "DeleteHistory" }, null, 200).catch(() => {});

// ---- writes in Saved Messages ----
const sent = await step("send_message me", "tg_send_message", { chat: "me", text: "[MCP-TEST] hello 🙂 **bold**", parseMode: "md" }, (o) => o.message?.id, 300);
const id = sent.message?.id;
await step("edit_message", "tg_edit_message", { chat: "me", messageId: id, text: "[MCP-TEST] edited" }, (o) => o.message?.text === "[MCP-TEST] edited", 200);
await step("react", "tg_react", { chat: "me", messageId: id, emoji: "👍" }, (o) => o.ok, 200);
await step("read back reaction", "tg_get_messages", { chat: "me", ids: [id] }, (o) => o.messages?.[0]?.reactions?.length > 0, 300);
await step("remove reaction", "tg_react", { chat: "me", messageId: id, emoji: "" }, (o) => o.ok, 200);
await step("pin", "tg_pin_message", { chat: "me", messageId: id }, (o) => o.pinned, 200);
await step("unpin", "tg_pin_message", { chat: "me", messageId: id, unpin: true }, (o) => o.pinned === false, 200);
const reply = await step("reply", "tg_send_message", { chat: "me", text: "[MCP-TEST] reply", replyTo: id }, (o) => o.message?.replyToMsgId === id, 300);
const fwd = await step("forward me→me", "tg_forward_messages", { fromChat: "me", ids: [id], toChat: "me" }, (o) => o.forwarded?.length === 1, 300);
const poll = await step("send_poll", "tg_send_poll", { chat: "me", question: "[MCP-TEST] poll?", answers: ["a", "b"] }, (o) => o.message?.media?.type === "poll", 300);
let file = {};
if (TEST_IMG) {
  file = await step("send_file", "tg_send_file", { chat: "me", filePath: TEST_IMG, caption: "[MCP-TEST] file" }, (o) => o.message?.media, 300);
  await step("download_media", "tg_download_media", { chat: "me", messageId: file.message?.id, outDir: TEST_OUT }, (o) => o.bytes > 1000, 300);
}
await step("download_profile_photo", "tg_download_profile_photo", { chat: "me", outDir: TEST_OUT }, (o) => "savedTo" in o, 200);
await step("mark_read", "tg_mark_read", { chat: "me" }, (o) => o.ok, 100);
await step("set_typing", "tg_set_typing", { chat: "me", action: "cancel" }, (o) => o.ok, 100);
await step("load_history me", "tg_load_history", { chat: "me", maxMessages: 20 }, (o) => o.count > 0, 200);
const ids = [id, reply.message?.id, fwd.forwarded?.[0]?.id, poll.message?.id, file.message?.id].filter(Boolean);
await step("delete test messages", "tg_delete_messages", { chat: "me", ids }, (o) => o.ok, 200);
await step("verify deleted", "tg_get_messages", { chat: "me", ids }, (o) => o.messages?.length === 0, 200);
console.log(fails ? `\n${fails} FAILED` : "\nALL LIVE BASIC OK");
try { await tg.client?.disconnect(); } catch {}
process.exit(fails ? 1 : 0);
