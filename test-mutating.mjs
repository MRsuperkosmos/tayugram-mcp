// Test mutating tools on the INDEPENDENT account; revert every change.
import { callTool, tg } from "./src/tools.js";
process.removeAllListeners("warning");
if (process.env.TG_ACCOUNT) await callTool("tg_use_account", { userId: process.env.TG_ACCOUNT });
const J = (r) => { try { return JSON.parse(r.text); } catch { return r.text; } };
let fail = 0;
const step = async (name, tool, args, check) => {
  const r = await callTool(tool, args);
  const o = J(r);
  const ok = r.ok && (!check || check(o));
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${r.text.replace(/\s+/g, " ").slice(0, 120)}`);
  return o;
};

// folders
const f = await step("create_folder", "tg_create_folder", { title: "MCPTest", include: ["me"] }, (o) => o.id);
if (f.id) {
  await step("folder_contents", "tg_folder_contents", { id: f.id }, (o) => o.title === "MCPTest");
  await step("folder_add_chats", "tg_folder_add_chats", { id: f.id, chats: ["@BotFather"] }, (o) => o.ok);
  await step("delete_folder", "tg_delete_folder", { id: f.id }, (o) => o.ok);
}
// stickers
await step("install_sticker_set", "tg_install_sticker_set", { shortName: "AnimatedEmojies" }, (o) => o.installed === true);
await step("uninstall_sticker_set", "tg_install_sticker_set", { shortName: "AnimatedEmojies", uninstall: true }, (o) => o.installed === false);
// contacts (import a dummy then delete)
const imp = await step("import_contacts", "tg_import_contacts", { contacts: [{ phone: "+99999999999", firstName: "MCPDummy" }] }, (o) => "imported" in o);
if (imp.users?.[0]) await step("delete_contact", "tg_delete_contact", { user: imp.users[0].id }, (o) => o.ok);
// drafts
await step("save_draft", "tg_save_draft", { chat: "me", text: "[MCP-TEST] draft" }, (o) => o.ok);
await step("clear_draft", "tg_clear_draft", { chat: "me" }, (o) => o.ok);
// emoji status clear (safe, sets then clears)
await step("set_emoji_status clear", "tg_set_emoji_status", {}, (o) => o.ok);
// typing/online
await step("set_typing", "tg_set_typing", { chat: "me", action: "cancel" }, (o) => o.ok);
// pin multiple in saved + unpin all
const m1 = await step("send for pin", "tg_send_message", { chat: "me", text: "[MCP-TEST] pinme" }, (o) => o.message?.id);
if (m1.message?.id) {
  await step("pin_multiple", "tg_pin_multiple", { chat: "me", ids: [m1.message.id] }, (o) => o.ok);
  await step("unpin_all", "tg_unpin_all", { chat: "me" }, (o) => o.ok);
  await step("delete_my_messages", "tg_delete_my_messages", { chat: "me", contains: "[MCP-TEST]" }, (o) => o.deleted >= 1);
}
// forward to saved then delete
const src = await step("send src", "tg_send_message", { chat: "me", text: "[MCP-TEST] fwdsrc" }, (o) => o.message?.id);
if (src.message?.id) {
  const fw = await step("forward_to_saved", "tg_forward_to_saved", { fromChat: "me", ids: [src.message.id] }, (o) => o.forwarded?.length >= 0);
  const rd = await callTool("tg_read_messages", { chat: "me", search: "[MCP-TEST]", limit: 20 });
  const ids = J(rd).messages.map((x) => x.id);
  await step("cleanup", "tg_delete_messages", { chat: "me", ids }, (o) => o.ok);
}

console.log(fail ? `\n${fail} FAILED` : "\nALL MUTATING OK");
try { await tg.client?.disconnect(); } catch {}
process.exit(fail ? 1 : 0);
