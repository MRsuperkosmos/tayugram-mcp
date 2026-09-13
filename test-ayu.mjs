// Live-on-disk test of the AyuGram tools and of the error path when Telegram
// credentials are missing. Safe: read-only, never launches the app.
import { callTool } from "./src/tools.js";
process.removeAllListeners("warning");
const show = (n, r, max = 700) => console.log(`\n== ${n} (${r.ok ? "ok" : "ERROR"}) ==\n` + r.text.slice(0, max));

show("tg_whoami without credentials", await callTool("tg_whoami"));
show("tg_login_code out of order", await callTool("tg_login_code", { code: "12345" }));
show("tg_logout without confirm", await callTool("tg_logout", { confirm: false }));

const top = await callTool("ayu_top_dialogs", { limit: 3 });
show("ayu_top_dialogs", top);
const topId = JSON.parse(top.text).dialogs[0].dialogId;

show("ayu_deleted_messages text filter", await callTool("ayu_deleted_messages", { text: "привет", limit: 2 }));
show("ayu_deleted_messages by dialog + since", await callTool("ayu_deleted_messages", { dialogId: topId, since: "2026-09-12", limit: 2 }));
show("ayu_deleted_messages -100 form", await callTool("ayu_deleted_messages", { dialogId: "-100" + topId.slice(1), limit: 1 }));
const ed = await callTool("ayu_edited_messages", { limit: 1 });
show("ayu_edited_messages", ed);
const e0 = JSON.parse(ed.text).rows[0];
show("ayu_message_history", await callTool("ayu_message_history", { dialogId: e0.dialogId, messageId: e0.messageId }));
const st = JSON.parse((await callTool("ayu_status", {})).text);
const anyAcc = st.database?.accountsInDb?.[0]?.accountUserId; // derived at runtime, no hard-coded ids
show("ayu_deleted_messages accountId + asc + offset", await callTool("ayu_deleted_messages", anyAcc ? { accountId: anyAcc, order: "asc", offset: 1, limit: 1 } : { order: "asc", offset: 1, limit: 1 }));
show("ayu_open_chat missing args", await callTool("ayu_open_chat", {}));
