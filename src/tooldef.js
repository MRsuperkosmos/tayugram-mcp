// Shared helpers for tool definitions.
import os from "node:os";
import path from "node:path";

export const S = (type, extra = {}) => ({ type, ...extra });
export const obj = (properties, required = []) => ({ type: "object", properties, required });
export const ARR = (itemType, extra = {}) => ({ type: "array", items: { type: itemType }, ...extra });
export const CHAT = S("string", { description: "Chat reference: @username, numeric id (users positive, channels -100…), +phone, t.me link, 'me' (Saved Messages), or part of a dialog title" });
export const DEFAULT_OUT = path.join(os.homedir(), "Downloads", "telegram-mcp");
export const iso = (unix) => (unix ? new Date(unix * 1000).toISOString() : null);
export const str = (v) => (v === undefined || v === null ? null : v.toString());
export const unix = (s) => Math.floor(new Date(s).getTime() / 1000);
export function clean(o) {
  if (o && typeof o === "object" && !Array.isArray(o)) for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
}
