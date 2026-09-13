// Deletes ONLY messages sent by this account that contain the [MCP-TEST] marker,
// in the given chats (default: Saved Messages). Everything else is untouched.
import { tg } from "./src/tools.js";
process.removeAllListeners("warning");
const chats = process.argv.slice(2).length ? process.argv.slice(2) : ["me"];
const c = await tg.ensureAuthorized();
const me = await c.getMe();
for (const chat of chats) {
  const e = await tg.resolve(chat);
  const msgs = await c.getMessages(e, { search: "[MCP-TEST]", limit: 200 });
  const mine = msgs.filter((m) => m.senderId?.toString() === me.id.toString() && /\[MCP-TEST\]/.test(m.message || ""));
  // also media/polls we sent whose caption/question carries the marker
  const ids = mine.map((m) => m.id);
  if (ids.length) await c.deleteMessages(e, ids, { revoke: true });
  console.log(`${chat}: deleted ${ids.length} test message(s)`, ids);
}
await c.disconnect();
process.exit(0);
