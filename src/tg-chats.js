// Chat / group / channel reads. All read-only or non-destructive: no leaving,
// no deleting, no admin rights changes, no invite creation. Mixed into TgClient.
import { Api, utils } from "telegram";
import bigInt from "big-integer";
import { serializeEntity, serializeMessage, describeMedia } from "./tg.js";
import { S, obj, ARR, CHAT, iso, str, clean } from "./tooldef.js";

function entMap(r) {
  const m = new Map();
  for (const u of r.users || []) m.set(str(utils.getPeerId(u)), u);
  for (const c of r.chats || []) m.set(str(utils.getPeerId(c)), c);
  return m;
}

function rights(r) {
  if (!r) return undefined;
  const out = {};
  for (const k of Object.keys(r)) if (r[k] === true && k !== "flags" && k !== "CONSTRUCTOR_ID" && k !== "SUBCLASS_OF_ID" && k !== "className" && k !== "classType") out[k] = true;
  return Object.keys(out).length ? out : undefined;
}

export const methods = {
  async admins(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const parts = await c.getParticipants(e, { filter: new Api.ChannelParticipantsAdmins(), limit: 200 });
    return {
      chat: serializeEntity(e),
      count: parts.length,
      admins: parts.map((u) => {
        const p = u.participant;
        return clean({ ...serializeEntity(u), role: p?.rank || (p instanceof Api.ChannelParticipantCreator ? "owner" : "admin"), adminRights: rights(p?.adminRights), promotedBy: p?.promotedBy ? str(p.promotedBy) : undefined });
      }),
    };
  },

  async participant(ref, userRef) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const u = await this.resolve(userRef);
    const r = await c.invoke(new Api.channels.GetParticipant({ channel: e, participant: u }));
    const p = r.participant;
    return clean({ user: serializeEntity(u), type: p.className.replace(/^ChannelParticipant/, "") || "member", rank: p.rank, adminRights: rights(p.adminRights), bannedRights: rights(p.bannedRights), joinedDate: p.date ? iso(p.date) : undefined });
  },

  async kickedMembers(ref, { limit = 100, search = "" } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const parts = await c.getParticipants(e, { filter: new Api.ChannelParticipantsKicked({ q: search }), limit });
    return { chat: serializeEntity(e), count: parts.length, members: parts.map((u) => serializeEntity(u)) };
  },

  async botMembers(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const parts = await c.getParticipants(e, { filter: new Api.ChannelParticipantsBots(), limit: 200 });
    return { chat: serializeEntity(e), count: parts.length, bots: parts.map((u) => serializeEntity(u)) };
  },

  async onlineCount(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetOnlines({ peer: e }));
    return { chat: serializeEntity(e), onlineCount: r.onlines };
  },

  async chatInvite(ref) {
    // READ existing primary invite link only (does not create/rotate).
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (e instanceof Api.Channel) {
      const f = await c.invoke(new Api.channels.GetFullChannel({ channel: e }));
      return { chat: serializeEntity(e), inviteLink: f.fullChat.exportedInvite?.link || null };
    }
    if (e instanceof Api.Chat) {
      const f = await c.invoke(new Api.messages.GetFullChat({ chatId: e.id }));
      return { chat: serializeEntity(e), inviteLink: f.fullChat.exportedInvite?.link || null };
    }
    return { inviteLink: null, note: "Users have no invite links." };
  },

  async checkInvite(hashOrLink) {
    const c = await this.ensureAuthorized();
    const m = String(hashOrLink).match(/(?:t\.me\/(?:joinchat\/|\+)|^\+)?([A-Za-z0-9_-]{10,})$/);
    const hash = m ? m[1] : String(hashOrLink);
    const r = await c.invoke(new Api.messages.CheckChatInvite({ hash }));
    if (r instanceof Api.ChatInviteAlready) return { alreadyMember: true, chat: serializeEntity(r.chat) };
    return clean({ alreadyMember: false, title: r.title, about: r.about, participantsCount: r.participantsCount, channel: !!r.channel, broadcast: !!r.broadcast, public: !!r.public, megagroup: !!r.megagroup, requestNeeded: !!r.requestNeeded });
  },

  async adminLog(ref, { query = "", limit = 50 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.channels.GetAdminLog({ channel: e, q: query, maxId: bigInt.zero, minId: bigInt.zero, limit }));
    const m = entMap(r);
    return {
      chat: serializeEntity(e),
      count: (r.events || []).length,
      events: (r.events || []).map((ev) => clean({ id: str(ev.id), date: iso(ev.date), by: nameOfMap(m, ev.userId), action: ev.action?.className?.replace(/^ChannelAdminLogEventAction/, "") })),
    };
    function nameOfMap(map, id) {
      const x = map.get(str(id));
      return x ? utils.getDisplayName(x) || x.username : str(id);
    }
  },

  async commonChats(userRef, { limit = 100 } = {}) {
    const c = await this.ensureAuthorized();
    const u = await this.resolve(userRef);
    const r = await c.invoke(new Api.messages.GetCommonChats({ userId: u, maxId: bigInt.zero, limit }));
    return { user: serializeEntity(u), count: (r.chats || []).length, chats: (r.chats || []).map((x) => serializeEntity(x)) };
  },

  async peerSettings(ref) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    const r = await c.invoke(new Api.messages.GetPeerSettings({ peer: e }));
    const s = r.settings;
    return clean({ chat: serializeEntity(e), canReportSpam: !!s.reportSpam, canAddContact: !!s.addContact, canBlockContact: !!s.blockContact, canShareContact: !!s.shareContact, needContactsException: !!s.needContactsException, autoArchived: !!s.autoarchived, requestChatToJoin: !!s.requestChatBroadcast, businessBotId: s.businessBotId ? str(s.businessBotId) : undefined });
  },

  async groupsForDiscussion() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.channels.GetGroupsForDiscussion());
    return { count: (r.chats || []).length, groups: (r.chats || []).map((x) => serializeEntity(x)) };
  },

  async inactiveChannels() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.channels.GetInactiveChannels());
    const dates = {};
    (r.dates || []).forEach((d, i) => (dates[i] = iso(d)));
    return { count: (r.chats || []).length, chats: (r.chats || []).map((x, i) => ({ ...serializeEntity(x), inactiveSince: dates[i] })) };
  },

  async pinnedDialogs({ folderId = 0 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.messages.GetPinnedDialogs({ folderId }));
    const m = entMap(r);
    return { count: (r.dialogs || []).length, dialogs: (r.dialogs || []).map((d) => ({ peerId: str(utils.getPeerId(d.peer)), title: (m.get(str(utils.getPeerId(d.peer))) && (utils.getDisplayName(m.get(str(utils.getPeerId(d.peer)))) || undefined)) })) };
  },

  async resolveLink(link) {
    const c = await this.ensureAuthorized();
    const s = String(link).trim();
    const inv = s.match(/(?:t\.me\/(?:joinchat\/|\+)|^\+)([A-Za-z0-9_-]{10,})$/);
    if (inv) return { type: "invite", ...(await this.checkInvite(inv[1])) };
    const um = s.match(/(?:t\.me\/|@)([A-Za-z0-9_]{3,})/);
    if (um) {
      const r = await c.invoke(new Api.contacts.ResolveUsername({ username: um[1] }));
      const e = r.users[0] || r.chats[0];
      return { type: "username", username: um[1], entity: serializeEntity(e) };
    }
    throw new Error("Unrecognized link/username: " + link);
  },

  async getChats(refs) {
    const c = await this.ensureAuthorized();
    const out = [];
    for (const r of refs) {
      try { out.push(serializeEntity(await this.resolve(r))); } catch (e) { out.push({ ref: r, error: e.message }); }
    }
    return { count: out.length, chats: out };
  },

  async chatPhotos(ref, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const e = await this.resolve(ref);
    if (e instanceof Api.User) {
      const r = await c.invoke(new Api.photos.GetUserPhotos({ userId: e, offset: 0, maxId: bigInt.zero, limit }));
      return { count: (r.photos || []).length, photos: (r.photos || []).map((p) => ({ id: str(p.id), date: iso(p.date), sizes: (p.sizes || []).map((s) => s.type) })) };
    }
    return { count: 0, note: "Use tg_get_chat / tg_download_profile_photo for group/channel photo." };
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_admins", "List admins of a group/channel with their roles and admin rights.", obj({ chat: CHAT }, ["chat"]), (a) => tg.admins(a.chat)),
  T("tg_participant", "A single member's status in a group/channel (member/admin/creator/banned, rights, join date).", obj({ chat: CHAT, user: CHAT }, ["chat", "user"]), (a) => tg.participant(a.chat, a.user)),
  T("tg_kicked_members", "Banned/removed members of a supergroup/channel (admin view).", obj({ chat: CHAT, limit: S("number"), search: S("string") }, ["chat"]), (a) => tg.kickedMembers(a.chat, a)),
  T("tg_bot_members", "Bots that are members of a group/channel.", obj({ chat: CHAT }, ["chat"]), (a) => tg.botMembers(a.chat)),
  T("tg_online_count", "How many members are online in a group/channel right now.", obj({ chat: CHAT }, ["chat"]), (a) => tg.onlineCount(a.chat)),
  T("tg_chat_invite", "Read the existing primary invite link of a group/channel (does not create or rotate).", obj({ chat: CHAT }, ["chat"]), (a) => tg.chatInvite(a.chat)),
  T("tg_check_invite", "Inspect an invite link/hash without joining (title, member count, whether you're already in).", obj({ link: S("string") }, ["link"]), (a) => tg.checkInvite(a.link)),
  T("tg_admin_log", "Recent admin/events log of a supergroup/channel (admin view).", obj({ chat: CHAT, query: S("string"), limit: S("number") }, ["chat"]), (a) => tg.adminLog(a.chat, a)),
  T("tg_common_chats", "Groups/channels you have in common with a user.", obj({ user: CHAT, limit: S("number") }, ["user"]), (a) => tg.commonChats(a.user, a)),
  T("tg_peer_settings", "Bar settings for a chat (can report spam / add contact / block, auto-archived…).", obj({ chat: CHAT }, ["chat"]), (a) => tg.peerSettings(a.chat)),
  T("tg_groups_for_discussion", "Groups you own that can be linked as a channel's discussion group.", obj({}), () => tg.groupsForDiscussion()),
  T("tg_inactive_channels", "Channels/supergroups you're in that have been inactive (candidates to leave).", obj({}), () => tg.inactiveChannels()),
  T("tg_pinned_dialogs", "Pinned chats (optionally in the archive folder=1).", obj({ folderId: S("number") }), (a) => tg.pinnedDialogs(a)),
  T("tg_resolve_link", "Resolve a t.me link / @username / invite link to the entity or invite info.", obj({ link: S("string") }, ["link"]), (a) => tg.resolveLink(a.link)),
  T("tg_get_chats", "Resolve several chat references at once to their entities.", obj({ refs: ARR("string") }, ["refs"]), (a) => tg.getChats(a.refs)),
  T("tg_chat_photos", "List a user's profile photos (ids/dates).", obj({ chat: CHAT, limit: S("number") }, ["chat"]), (a) => tg.chatPhotos(a.chat, a)),
];
