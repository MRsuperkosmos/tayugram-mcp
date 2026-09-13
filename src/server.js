#!/usr/bin/env node
// Telegram + AyuGram MCP server (stdio).
// Live account access goes over MTProto (GramJS) with your own api_id/api_hash;
// AyuGram extras read its local database/settings and drive the app via tg:// links.

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { createRequire } from "node:module";
import { toolList, callTool, tg } from "./tools.js";

const PKG = createRequire(import.meta.url)("../package.json");

// stdout is the MCP channel; keep every library log on stderr.
console.log = (...a) => console.error(...a);
process.removeAllListeners("warning");
process.on("warning", (w) => { if (!/sqlite/i.test(String(w.message))) console.error(w); });

const server = new Server({ name: "telegram-ayugram-mcp", version: PKG.version }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolList() }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  const r = await callTool(name, args || {});
  return { content: [{ type: "text", text: r.text }], isError: !r.ok };
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`[telegram-mcp] ready, ${toolList().length} tools`);

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    try { await tg.client?.disconnect(); } catch {}
    process.exit(0);
  });
}
process.stdin.on("close", async () => {
  try { await tg.client?.disconnect(); } catch {}
  process.exit(0);
});
