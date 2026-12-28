// Generates TOOLS.md: a numbered catalogue of every tool with its description,
// grouped by module, straight from the live registry (single source of truth).
import { tools as ALL, tg, ayu } from "../src/tools.js";
import * as Messages from "../src/tg-messages.js";
import * as Chats from "../src/tg-chats.js";
import * as Contacts from "../src/tg-contacts.js";
import * as Account from "../src/tg-account.js";
import * as Discovery from "../src/tg-discovery.js";
import * as Folders from "../src/tg-folders.js";
import * as Stats from "../src/tg-stats.js";
import * as Extra from "../src/tg-extra.js";
import * as More from "../src/tg-more.js";
import * as AyuExtra from "../src/ayu-extra.js";
import * as Power from "../src/ayu-power.js";
import * as Rich from "../src/tg-rich.js";
import fs from "node:fs";

const groups = [
  ["Messages, media, polls, bots & Saved Messages", Messages],
  ["Chats, groups & channels", Chats],
  ["Contacts, users & privacy", Contacts],
  ["Account, sessions & profile", Account],
  ["Stickers, GIFs, stories & discovery", Discovery],
  ["Folders & message metadata", Folders],
  ["Statistics", Stats],
  ["Helpers & bulk actions", Extra],
  ["Power-user reads", More],
  ["AyuGram archive (extended)", AyuExtra],
  ["AyuGram anti-throttle & system power", Power],
  ["Rich messages", Rich],
];
const nameToGroup = new Map();
for (const [label, mod] of groups) for (const t of mod.tools(tg, ayu)) nameToGroup.set(t.name, label);

// base = tools defined inline in tools.js (not in any module)
const buckets = new Map();
buckets.set("Core Telegram (setup, accounts, dialogs, messages, search, media)", []);
for (const [label] of groups) buckets.set(label, []);
for (const t of ALL) {
  const g = nameToGroup.get(t.name) || "Core Telegram (setup, accounts, dialogs, messages, search, media)";
  buckets.get(g).push(t);
}

const mut = ALL.filter((t) => t.mutating).length;
let n = 0;
let out = `# Tool reference

All **${ALL.length} tools** exposed by \`tayugram-mcp\` (${ALL.length - mut} read, ${mut} write). Write tools are marked **✎** and are paced through the rate‑limited queue; everything else is read‑only. Generated from the source registry.

Argument conventions: \`chat\` accepts \`@username\`, a numeric id (users positive, channels \`-100…\`), \`+phone\`, a \`t.me/…\` link, \`me\` (Saved Messages), or part of a dialog title. See the [README](README.md) for setup.

`;

for (const [label, list] of buckets) {
  if (!list.length) continue;
  out += `\n## ${label}\n\n`;
  for (const t of list) {
    n++;
    const req = (t.inputSchema && t.inputSchema.required) || [];
    const reqStr = req.length ? `  _(required: ${req.map((r) => "`" + r + "`").join(", ")})_` : "";
    out += `${n}. **\`${t.name}\`**${t.mutating ? " ✎" : ""} — ${t.description}${reqStr}\n`;
  }
}

out += `\n---\n_Total: ${ALL.length} tools (${ALL.length - mut} read, ${mut} write). Regenerate with \`node tools/gen-tools-md.mjs\`._\n`;

fs.writeFileSync(new URL("../TOOLS.md", import.meta.url), out, "utf8");
console.log(`wrote TOOLS.md — ${n} tools listed`);
process.exit(0);
