#!/usr/bin/env node
// Call any tool from the command line (same process, no MCP framing):
//   node src/cli.js tg_status
//   node src/cli.js tg_read_messages @file.json          (PowerShell eats quotes; use a file)
//   node src/cli.js tg_send_message '{"chat":"me","text":"hi"}'
//   node src/cli.js --list
import fs from "node:fs";
import { toolList, callTool, tg } from "./tools.js";

process.removeAllListeners("warning");
const [, , name, rawArgs] = process.argv;
if (!name || name === "--list") {
  for (const t of toolList()) console.log(t.name.padEnd(28), t.description.slice(0, 100));
  process.exit(0);
}
let args = {};
if (rawArgs) args = JSON.parse(rawArgs.startsWith("@") ? fs.readFileSync(rawArgs.slice(1), "utf8") : rawArgs);
const r = await callTool(name, args);
console.log(r.text);
try { await tg.client?.disconnect(); } catch {}
process.exit(r.ok ? 0 : 1);
