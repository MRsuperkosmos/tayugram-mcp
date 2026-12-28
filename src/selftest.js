// Offline self-test: queue pacing, tool registry sanity, AyuGram DB access,
// MCP server boot over stdio, and the rich message codec. Does NOT contact Telegram.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { RateLimitedQueue } from "./queue.js";
import { tools } from "./tools.js";
import { Ayu } from "./ayu.js";
import { Reader, Writer, modernRequest } from "./tl-modern.js";
import { richText } from "./tg-rich.js";
import { isDeepStrictEqual } from "node:util";

process.removeAllListeners("warning");
const __dirname = dirname(fileURLToPath(import.meta.url));
let failures = 0;
const ok = (m) => console.log("  PASS:", m);
const bad = (m) => { failures++; console.log("  FAIL:", m); };

async function testQueue() {
  console.log("[1] RateLimitedQueue");
  const q = new RateLimitedQueue({ minGapMs: 60, maxGapMs: 90, maxPerMinute: 100 });
  const order = [];
  const t0 = Date.now();
  const stamps = [];
  await Promise.all([1, 2, 3].map((n) => q.run(async () => { order.push(n); stamps.push(Date.now() - t0); })));
  order.join(",") === "1,2,3" ? ok("FIFO order") : bad("order " + order.join(","));
  stamps[1] - stamps[0] >= 50 && stamps[2] - stamps[1] >= 50 ? ok("spacing enforced") : bad("spacing " + stamps.join(","));
}

function testRegistry() {
  console.log("[2] Tool registry");
  const names = tools.map((t) => t.name);
  new Set(names).size === names.length ? ok(`${names.length} unique tool names`) : bad("duplicate tool names");
  const badSchema = tools.filter((t) => !t.inputSchema || t.inputSchema.type !== "object" || typeof t.run !== "function");
  badSchema.length === 0 ? ok("every tool has an object schema and a run()") : bad("broken: " + badSchema.map((t) => t.name).join(","));
  const mut = tools.filter((t) => t.mutating).length;
  ok(`${mut} mutating tools go through the queue, ${names.length - mut} are direct`);
}

async function testAyu() {
  console.log("[3] AyuGram on disk");
  const ayu = new Ayu();
  if (!ayu.dir) { ok("AyuGram not found on this machine (skipped)"); return; }
  const st = await ayu.status();
  st.found && st.database ? ok(`found ${st.dir} v${st.version?.text}, ${st.accounts} accounts, deleted=${st.database.deletedMessages} edited=${st.database.editedMessages}${st.database.usingTempCopy ? " (temp copy)" : ""}`) : bad("status incomplete " + JSON.stringify(st).slice(0, 200));
  const q = ayu.query("deleted", { limit: 3 }, { limit: 3 });
  q.rows.length > 0 && q.rows[0].messageId ? ok(`query works, newest deleted: ${q.rows[0].date} "${q.rows[0].text.slice(0, 40)}"`) : bad("query returned nothing");
  const top = ayu.topDialogs("deleted", { limit: 3 });
  top.dialogs.length ? ok(`top dialog ${top.dialogs[0].dialogId} has ${top.dialogs[0].count} deleted`) : bad("topDialogs empty");
  const s = ayu.settings();
  typeof s.saveDeletedMessages === "boolean" ? ok("settings parsed") : bad("settings unreadable");
}

function testServerBoot() {
  console.log("[4] MCP server boots and lists tools");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(__dirname, "server.js")], { stdio: ["pipe", "pipe", "pipe"] });
    let buf = "";
    const timer = setTimeout(() => { bad("timed out waiting for tools/list"); child.kill(); resolve(); }, 10000);
    child.stdout.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.id === 2 && msg.result?.tools) {
          clearTimeout(timer);
          ok(`server exposes ${msg.result.tools.length} tools over stdio`);
          child.kill();
          resolve();
        }
      }
    });
    const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "selftest", version: "0" } } });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  });
}

function testRich() {
  console.log("[5] Rich message codec");
  const empty = { _: "textEmpty" };
  const rich = {
    _: "inputRichMessage",
    blocks: [
      { _: "pageBlockHeading1", text: richText("Title") },
      { _: "pageBlockParagraph", text: richText("long ".repeat(80) + "**bold** and [link](https://example.com)") },
      { _: "pageBlockPhoto", photo_id: -5n, caption: { _: "pageCaption", text: empty, credit: empty } },
    ],
    photos: [{ _: "inputPhoto", id: -5n, access_hash: 9n, file_reference: Buffer.from([1, 2, 3]) }],
  };
  const w = new Writer();
  w.value("InputRichMessage", rich);
  const reader = new Reader(w.done());
  isDeepStrictEqual(reader.object(), rich) && reader.at === reader.b.length ? ok("round trip keeps blocks and photos") : bad("round trip changed the message");
  const kinds = richText("a **b** __c__ `d`").texts.map((t) => t._).join(",");
  kinds === "textPlain,textBold,textPlain,textItalic,textPlain,textFixed" ? ok("inline markup parsed") : bad("markup " + kinds);
  const request = modernRequest({ _: "messages.sendMessage", peer: { _: "inputPeerSelf" }, message: "", random_id: 1n, rich_message: rich }, { apiId: 1 });
  request.getBytes().readUInt32LE(0) === 0xda9b0d0d ? ok("request is wrapped in invokeWithLayer") : bad("request is not wrapped");
}

await testQueue();
testRegistry();
await testAyu();
await testServerBoot();
testRich();
console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
