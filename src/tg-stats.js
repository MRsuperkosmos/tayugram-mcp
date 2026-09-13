// Channel / group / message statistics and a few analytics helpers.
// All read-only.
import { Api, utils } from "telegram";
import { serializeEntity } from "./tg.js";
import { S, obj, CHAT, iso, str, clean } from "./tooldef.js";

const val = (v) => (v && typeof v === "object" && "current" in v ? { current: v.current, previous: v.previous, change: Math.round((v.current - v.previous) * 100) / 100 } : v);

export const methods = {
  async channelStats(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    let r, kind;
    try {
      r = await c.invoke(new Api.stats.GetBroadcastStats({ channel: e }));
      kind = "broadcast";
    } catch {
      r = await c.invoke(new Api.stats.GetMegagroupStats({ channel: e }));
      kind = "megagroup";
    }
    return clean({
      chat: serializeEntity(e),
      kind,
      followers: val(r.followers),
      viewsPerPost: val(r.viewsPerPost),
      sharesPerPost: val(r.sharesPerPost),
      reactionsPerPost: val(r.reactionsPerPost),
      enabledNotifications: r.enabledNotifications ? Math.round((r.enabledNotifications.part / r.enabledNotifications.total) * 1000) / 10 + "%" : undefined,
      members: val(r.members),
      messages: val(r.messages),
      viewers: val(r.viewers),
      posters: val(r.posters),
      period: r.period ? { from: iso(r.period.minDate), to: iso(r.period.maxDate) } : undefined,
    });
  },
  async messageStats(ref, messageId) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.stats.GetMessageStats({ channel: e, msgId: Number(messageId) }));
    return { messageId: Number(messageId), views: r.viewsGraph ? "graph available" : undefined, note: "Detailed graphs are token-encoded; use the app for charts." };
  },
  async messagePublicForwards(ref, messageId, { limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.stats.GetMessagePublicForwards({ channel: e, msgId: Number(messageId), offset: "", limit }));
    return { count: r.count ?? (r.forwards || []).length, forwards: (r.forwards || []).map((f) => clean({ chatId: f.peer ? str(utils.getPeerId(f.peer)) : undefined, messageId: f.messageId })) };
  },
  async unreadMarks() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetDialogUnreadMarks());
    return { count: r.length, markedUnread: r.map((d) => str(utils.getPeerId(d.peer))) };
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_channel_stats", "Statistics for a channel/supergroup you administer (followers, views, shares, reactions, growth).", obj({ chat: CHAT }, ["chat"]), (a) => tg.channelStats(a.chat)),
  T("tg_message_stats", "Availability of statistics for a specific channel post.", obj({ chat: CHAT, messageId: S("number") }, ["chat", "messageId"]), (a) => tg.messageStats(a.chat, a.messageId)),
  T("tg_message_public_forwards", "Public channels/messages that forwarded a given channel post.", obj({ chat: CHAT, messageId: S("number"), limit: S("number") }, ["chat", "messageId"]), (a) => tg.messagePublicForwards(a.chat, a.messageId, a)),
  T("tg_unread_marks", "Chats you manually marked as unread.", obj({}), () => tg.unreadMarks()),
];
