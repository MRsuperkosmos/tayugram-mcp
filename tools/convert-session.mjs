// Convert a Telethon string session (written by session-from-tdata.py) into a
// GramJS StringSession and register it as an account in config.json.
//   node tools/convert-session.mjs <telethon.txt> <userId> <mode qr|shared> <label> [deviceJson]
// Also stores apiId/apiHash (desktop-client pair) if config has none yet.
import fs from "node:fs";
import { StringSession } from "telegram/sessions/index.js";
import { AuthKey } from "telegram/crypto/AuthKey.js";
import { writeSession, writeConfig, upsertAccount, readConfig } from "../src/config.js";

const [, , file, userId, mode, label, deviceJson, apiId, apiHash] = process.argv;
const s = fs.readFileSync(file, "utf8").trim();
if (!s.startsWith("1")) throw new Error("unexpected Telethon session version");
const buf = Buffer.from(s.slice(1), "base64url");
// Telethon: >B{ip}sH256s  → dcId(1) ip(4 or 16) port(2) key(256)
const dcId = buf.readUInt8(0);
const ipLen = buf.length - 1 - 2 - 256;
const ipBytes = buf.subarray(1, 1 + ipLen);
const ip = ipLen === 4 ? Array.from(ipBytes).join(".") : Array.from({ length: 8 }, (_, i) => ipBytes.readUInt16BE(i * 2).toString(16)).join(":");
const port = buf.readUInt16BE(1 + ipLen);
const key = buf.subarray(1 + ipLen + 2);
const session = new StringSession("");
session.setDC(dcId, ip, port);
const ak = new AuthKey();
await ak.setKey(key);
session.setAuthKey(ak);
const acc = { sessionFile: `session-${userId}.txt`, mode, label };
if (deviceJson) {
  // either inline JSON or @file.json (a map keyed by userId, or a single device object)
  const raw = deviceJson.startsWith("@") ? JSON.parse(fs.readFileSync(deviceJson.slice(1), "utf8")) : JSON.parse(deviceJson);
  acc.device = raw[userId] || raw;
}
upsertAccount(userId, acc);
const p = writeSession(session.save(), userId);
const cfg = readConfig();
if (apiId && apiHash && !cfg.apiId) writeConfig({ apiId: Number(apiId), apiHash });
console.log(JSON.stringify({ ok: true, userId, mode, dcId, ip, port, savedTo: p }));
