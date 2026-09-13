#!/usr/bin/env node
// Interactive one-time login from a terminal (alternative to the tg_login_* tools).
//   node src/login.js            → asks api_id/api_hash if missing, phone, code, 2FA password
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { getCredentials, writeConfig, readSession, writeSession, SESSION_FILE } from "./config.js";

process.removeAllListeners("warning");
const rl = readline.createInterface({ input, output });
const ask = (q) => rl.question(q).then((s) => s.trim());

let { apiId, apiHash, configured } = getCredentials();
if (!configured) {
  console.log("Get api_id and api_hash at https://my.telegram.org → API development tools.");
  apiId = Number(await ask("api_id: "));
  apiHash = await ask("api_hash: ");
  writeConfig({ apiId, apiHash });
}
const client = new TelegramClient(new StringSession(readSession()), apiId, apiHash, { connectionRetries: 5, deviceModel: "telegram-ayugram-mcp", appVersion: "0.1.0" });
client.setLogLevel("error");
await client.start({
  phoneNumber: () => ask("Phone (+123…): "),
  phoneCode: (viaApp) => ask(viaApp ? "Code (sent to your other Telegram app, e.g. AyuGram): " : "Code (SMS): "),
  password: () => ask("Two-step verification password: "),
  onError: (e) => { console.error("Error:", e.errorMessage || e.message); return false; },
});
writeSession(client.session.save());
const me = await client.getMe();
console.log(`Logged in as ${me.firstName || ""} ${me.lastName || ""} (@${me.username || "-"}, id ${me.id}). Session saved to ${SESSION_FILE}`);
await client.disconnect();
rl.close();
process.exit(0);
