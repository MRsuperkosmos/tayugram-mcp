// Account & profile: sessions (read-only — never reset, to avoid logging out
// AyuGram), username, profile photo, notify settings, themes, wallpapers,
// content settings. Nothing here can log the account out or delete it.
import fs from "node:fs";
import path from "node:path";
import { Api } from "telegram";
import bigInt from "big-integer";
import { serializeEntity } from "./tg.js";
import { S, obj, CHAT, iso, str, clean } from "./tooldef.js";

export const methods = {
  async authorizations() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetAuthorizations());
    return {
      ttlDays: r.authorizationTtlDays,
      count: (r.authorizations || []).length,
      sessions: (r.authorizations || []).map((a) =>
        clean({ hash: str(a.hash), current: !!a.current, official: !!a.officialApp, device: a.deviceModel, platform: a.platform, system: a.systemVersion, app: `${a.appName} ${a.appVersion}`, country: a.country, ip: a.ip, created: iso(a.dateCreated), lastActive: iso(a.dateActive), unconfirmed: !!a.unconfirmed })
      ),
    };
  },
  async webAuthorizations() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetWebAuthorizations());
    return { count: (r.authorizations || []).length, sessions: (r.authorizations || []).map((a) => clean({ hash: str(a.hash), domain: a.domain, bot: a.botId ? str(a.botId) : undefined, browser: a.browser, platform: a.platform, ip: a.ip, region: a.region, created: iso(a.dateCreated), lastActive: iso(a.dateActive) })) };
  },
  async setUsername(username) {
    const c = await this.ensureAuthorized();
    const u = await c.invoke(new Api.account.UpdateUsername({ username: String(username).replace(/^@/, "") }));
    return { ok: true, me: serializeEntity(u) };
  },
  async checkUsername(username) {
    const c = await this.ensureAuthorized();
    const ok = await c.invoke(new Api.account.CheckUsername({ username: String(username).replace(/^@/, "") }));
    return { username, available: !!ok };
  },
  async setProfilePhoto(filePath) {
    const c = await this.ensureAuthorized();
    if (!fs.existsSync(filePath)) throw new Error("File not found: " + filePath);
    const file = await c.uploadFile({ file: new (await import("telegram/client/uploads.js")).CustomFile(path.basename(filePath), fs.statSync(filePath).size, filePath), workers: 1 });
    const r = await c.invoke(new Api.photos.UploadProfilePhoto({ file }));
    return { ok: true, photoId: r.photo ? str(r.photo.id) : null };
  },
  async notifySettings(ref = null) {
    const c = await this.ensureAuthorized();
    let peer;
    if (ref) peer = new Api.InputNotifyPeer({ peer: await c.getInputEntity(await this.resolve(ref)) });
    else peer = new Api.InputNotifyUsers();
    const r = await c.invoke(new Api.account.GetNotifySettings({ peer }));
    return clean({ target: ref || "all users", silent: !!r.silent, muteUntil: r.muteUntil ? iso(r.muteUntil) : undefined, showPreviews: r.showPreviews, sound: r.otherSound?.className || r.iosSound?.className });
  },
  async contentSettings() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetContentSettings());
    return { sensitiveEnabled: !!r.sensitiveEnabled, sensitiveCanChange: !!r.sensitiveCanChange };
  },
  async themes() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetThemes({ format: "classic", hash: bigInt.zero }));
    return { count: (r.themes || []).length, themes: (r.themes || []).map((t) => ({ id: str(t.id), title: t.title, slug: t.slug, default: !!t.default })) };
  },
  async chatThemes() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetChatThemes({ hash: bigInt.zero }));
    return { count: (r.themes || []).length, themes: (r.themes || []).map((t) => ({ emoji: t.emoticon, id: str(t.id) })) };
  },
  async wallpapers() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetWallPapers({ hash: bigInt.zero }));
    return { count: (r.wallpapers || []).length, wallpapers: (r.wallpapers || []).slice(0, 40).map((w) => ({ id: str(w.id), slug: w.slug, default: !!w.default, pattern: !!w.pattern, dark: !!w.dark })) };
  },
  async connectedBots() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetConnectedBots());
    return { count: (r.connectedBots || []).length, bots: (r.connectedBots || []).map((b) => ({ botId: str(b.botId), canReply: !!b.canReply })) };
  },
  async setEmojiStatus(documentId = null, { until = null } = {}) {
    const c = await this.ensureAuthorized();
    const status = documentId ? new Api.EmojiStatus({ documentId: bigInt(documentId), until: until ? Math.floor(new Date(until).getTime() / 1000) : undefined }) : new Api.EmojiStatusEmpty();
    await c.invoke(new Api.account.UpdateEmojiStatus({ emojiStatus: status }));
    return { ok: true, cleared: !documentId };
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_sessions", "List active login sessions/devices on your account (read-only; this MCP never terminates sessions, so AyuGram stays logged in).", obj({}), () => tg.authorizations()),
  T("tg_web_sessions", "List active web/bot login sessions.", obj({}), () => tg.webAuthorizations()),
  T("tg_set_username", "Set your public @username.", obj({ username: S("string") }, ["username"]), (a) => tg.setUsername(a.username), true),
  T("tg_check_username", "Check whether a @username is available.", obj({ username: S("string") }, ["username"]), (a) => tg.checkUsername(a.username)),
  T("tg_set_profile_photo", "Set your profile photo from an image file.", obj({ filePath: S("string") }, ["filePath"]), (a) => tg.setProfilePhoto(a.filePath), true),
  T("tg_notify_settings", "Notification settings for a chat, or for all users if no chat given.", obj({ chat: CHAT }), (a) => tg.notifySettings(a.chat || null)),
  T("tg_content_settings", "Whether sensitive content is enabled for your account.", obj({}), () => tg.contentSettings()),
  T("tg_themes", "Cloud chat themes saved on your account.", obj({}), () => tg.themes()),
  T("tg_chat_themes", "Available per-chat emoji themes.", obj({}), () => tg.chatThemes()),
  T("tg_wallpapers", "Available chat wallpapers.", obj({}), () => tg.wallpapers()),
  T("tg_connected_bots", "Business bots connected to your account.", obj({}), () => tg.connectedBots()),
  T("tg_set_emoji_status", "Set (or clear, with no documentId) your premium emoji status.", obj({ documentId: S("string"), until: S("string") }), (a) => tg.setEmojiStatus(a.documentId || null, a), true),
];
