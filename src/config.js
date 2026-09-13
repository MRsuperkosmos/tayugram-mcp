// Configuration: API credentials, per-account sessions, AyuGram location.
// Priority: environment variables > config file > defaults.
//
//   TG_API_ID / TG_API_HASH   — from https://my.telegram.org (or the desktop-client pair AyuGram ships with)
//   TG_DATA_DIR               — where config.json + session files live (default ~/.telegram-mcp)
//   TG_ACCOUNT                — user id of the account to use (overrides config.activeUserId)
//   AYUGRAM_DIR               — folder that contains AyuGram.exe and tdata/
//   AYUGRAM_DOWNLOADS         — AyuGram download folder (exports, media)
//   TG_MIN_GAP_MS / TG_MAX_GAP_MS / TG_MAX_PER_MINUTE — write pacing
//
// config.json shape:
//   { apiId, apiHash, activeUserId, ayugramDir, ayugramDownloads,
//     accounts: { "<userId>": { sessionFile, mode: "qr"|"shared"|"phone", label, device: {deviceModel, systemVersion, appVersion, langCode, systemLangCode, langPack} } } }

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export const DATA_DIR = process.env.TG_DATA_DIR || path.join(os.homedir(), ".telegram-mcp");
export const CONFIG_FILE = path.join(DATA_DIR, "config.json");
export const LEGACY_SESSION_FILE = path.join(DATA_DIR, "session.txt");

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  } catch {
    return {};
  }
}

export function writeConfig(patch) {
  ensureDataDir();
  const cur = readConfig();
  const next = { ...cur, ...patch };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), "utf8");
  return next;
}

export function getCredentials() {
  const cfg = readConfig();
  const apiId = Number(process.env.TG_API_ID || cfg.apiId || 0);
  const apiHash = String(process.env.TG_API_HASH || cfg.apiHash || "");
  return { apiId, apiHash, configured: apiId > 0 && apiHash.length >= 16 };
}

// ---- accounts ----

export function listAccounts() {
  const cfg = readConfig();
  const active = activeUserId();
  return Object.entries(cfg.accounts || {}).map(([userId, a]) => ({
    userId,
    label: a.label || null,
    mode: a.mode || "phone",
    hasSession: !!readSessionFor(userId),
    active: userId === active,
  }));
}

export function activeUserId() {
  const cfg = readConfig();
  const env = process.env.TG_ACCOUNT;
  if (env && cfg.accounts?.[env]) return String(env);
  if (cfg.activeUserId && cfg.accounts?.[cfg.activeUserId]) return String(cfg.activeUserId);
  const first = Object.keys(cfg.accounts || {})[0];
  return first || null;
}

export function accountInfo(userId = activeUserId()) {
  const cfg = readConfig();
  return userId ? { userId, ...(cfg.accounts?.[userId] || {}) } : null;
}

export function setActiveAccount(userId) {
  const cfg = readConfig();
  if (!cfg.accounts?.[userId]) throw new Error(`Unknown account ${userId}. Known: ${Object.keys(cfg.accounts || {}).join(", ") || "none"}`);
  writeConfig({ activeUserId: String(userId) });
  return accountInfo(String(userId));
}

export function markMainUnsafe() {
  // Called once during setup: the "shared" (imported from AyuGram tdata) session
  // uses the SAME authorization as the running AyuGram and interferes with its
  // update sync. Flag it so the client refuses to connect while AyuGram runs.
  const cfg = readConfig();
  const accounts = { ...(cfg.accounts || {}) };
  for (const [id, a] of Object.entries(accounts)) if (a.mode === "shared") accounts[id] = { ...a, unsafeConcurrent: true };
  writeConfig({ accounts });
}

export function upsertAccount(userId, data) {
  const cfg = readConfig();
  const accounts = { ...(cfg.accounts || {}) };
  accounts[String(userId)] = { ...(accounts[String(userId)] || {}), ...data };
  const patch = { accounts };
  if (!cfg.activeUserId) patch.activeUserId = String(userId);
  writeConfig(patch);
}

function sessionPathFor(userId) {
  const a = accountInfo(userId);
  if (a?.sessionFile) return path.isAbsolute(a.sessionFile) ? a.sessionFile : path.join(DATA_DIR, a.sessionFile);
  return userId ? path.join(DATA_DIR, `session-${userId}.txt`) : LEGACY_SESSION_FILE;
}

export function readSessionFor(userId) {
  try {
    return fs.readFileSync(sessionPathFor(userId), "utf8").trim();
  } catch {
    return "";
  }
}

export function readSession() {
  const id = activeUserId();
  if (id) return readSessionFor(id);
  try {
    return fs.readFileSync(LEGACY_SESSION_FILE, "utf8").trim();
  } catch {
    return "";
  }
}

export function writeSession(str, userId = activeUserId()) {
  ensureDataDir();
  const p = userId ? sessionPathFor(userId) : LEGACY_SESSION_FILE;
  fs.writeFileSync(p, str, "utf8");
  return p;
}

export function deviceProfile(userId = activeUserId()) {
  const a = accountInfo(userId);
  return {
    deviceModel: a?.device?.deviceModel || "Desktop",
    systemVersion: a?.device?.systemVersion || "Windows 11",
    appVersion: a?.device?.appVersion || "7.0.9 x64",
    langCode: a?.device?.langCode || "ru",
    systemLangCode: a?.device?.systemLangCode || "ru-RU",
    langPack: a?.device?.langPack || "tdesktop",
  };
}

// ---- AyuGram ----

const AYU_CANDIDATES = () => [
  process.env.AYUGRAM_DIR,
  readConfig().ayugramDir,
  path.join(os.homedir(), "Downloads", "Telegram Desktop", "AyuGram"),
  path.join(os.homedir(), "AppData", "Roaming", "AyuGram Desktop"),
  path.join(os.homedir(), "AppData", "Roaming", "AyuGram"),
  path.join(os.homedir(), "AppData", "Local", "Programs", "AyuGram"),
  path.join(os.homedir(), "Desktop", "AyuGram"),
];

/** Locate the AyuGram install folder (must contain tdata/). Returns null if not found. */
export function findAyuGramDir() {
  for (const c of AYU_CANDIDATES()) {
    if (!c) continue;
    if (fs.existsSync(path.join(c, "tdata"))) return c;
  }
  return null;
}

export function ayuDownloadsDir() {
  const cfg = readConfig();
  const candidates = [process.env.AYUGRAM_DOWNLOADS, cfg.ayugramDownloads, path.join(os.homedir(), "Downloads", "Telegram Desktop")];
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  return null;
}

export function pacing() {
  return {
    minGapMs: Number(process.env.TG_MIN_GAP_MS || 1500),
    maxGapMs: Number(process.env.TG_MAX_GAP_MS || 4000),
    maxPerMinute: Number(process.env.TG_MAX_PER_MINUTE || 20),
  };
}
