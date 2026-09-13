// Contacts, users, privacy. Reads plus non-destructive contact edits.
import { Api, utils } from "telegram";
import bigInt from "big-integer";
import { serializeEntity } from "./tg.js";
import { S, obj, ARR, CHAT, iso, str, clean } from "./tooldef.js";

const privacyKeys = {
  status_timestamp: Api.InputPrivacyKeyStatusTimestamp,
  phone_number: Api.InputPrivacyKeyPhoneNumber,
  profile_photo: Api.InputPrivacyKeyProfilePhoto,
  forwards: Api.InputPrivacyKeyForwards,
  phone_call: Api.InputPrivacyKeyPhoneCall,
  added_by_phone: Api.InputPrivacyKeyAddedByPhone,
  voice_messages: Api.InputPrivacyKeyVoiceMessages,
  about: Api.InputPrivacyKeyAbout,
  birthday: Api.InputPrivacyKeyBirthday,
  chat_invite: Api.InputPrivacyKeyChatInvite,
};

function privacyRule(r) {
  return r.map((x) => x.className.replace(/^PrivacyValue/, "")).join(", ");
}

export const methods = {
  async userFull(userRef) {
    const c = await this.ensureAuthorized();
    const u = await this.resolve(userRef);
    const r = await c.invoke(new Api.users.GetFullUser({ id: u }));
    const f = r.fullUser;
    const base = serializeEntity(r.users?.[0] || u, { full: true });
    return clean({
      ...base,
      bio: f.about,
      commonChatsCount: f.commonChatsCount,
      blocked: !!f.blocked || undefined,
      phoneCallsAvailable: !!f.phoneCallsAvailable || undefined,
      videoCallsAvailable: !!f.videoCallsAvailable || undefined,
      voiceMessagesForbidden: !!f.voiceMessagesForbidden || undefined,
      birthday: f.birthday ? `${f.birthday.day}.${f.birthday.month}${f.birthday.year ? "." + f.birthday.year : ""}` : undefined,
      personalChannelId: f.personalChannelId ? str(f.personalChannelId) : undefined,
      pinnedMsgId: f.pinnedMsgId,
      profilePhotoId: f.profilePhoto ? str(f.profilePhoto.id) : undefined,
      botDescription: f.botInfo?.description,
      businessHours: f.businessWorkHours ? true : undefined,
    });
  },

  async userPhotos(userRef, { limit = 20 } = {}) {
    const c = await this.ensureAuthorized();
    const u = await this.resolve(userRef);
    const r = await c.invoke(new Api.photos.GetUserPhotos({ userId: u, offset: 0, maxId: bigInt.zero, limit }));
    return { user: serializeEntity(u), count: (r.photos || []).length, total: r.count ?? (r.photos || []).length, photos: (r.photos || []).map((p) => ({ id: str(p.id), date: iso(p.date), video: !!(p.videoSizes && p.videoSizes.length) })) };
  },

  async blockedList({ limit = 100 } = {}) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.contacts.GetBlocked({ offset: 0, limit }));
    const m = new Map((r.users || []).map((u) => [str(utils.getPeerId(u)), u]));
    for (const ch of r.chats || []) m.set(str(utils.getPeerId(ch)), ch);
    return { count: r.count ?? (r.blocked || []).length, blocked: (r.blocked || []).map((b) => ({ peerId: str(utils.getPeerId(b.peerId)), name: (m.get(str(utils.getPeerId(b.peerId))) && utils.getDisplayName(m.get(str(utils.getPeerId(b.peerId))))) || undefined, date: iso(b.date) })) };
  },

  async contactStatuses() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.contacts.GetStatuses());
    return { count: r.length, statuses: r.map((s) => ({ userId: str(s.userId), status: s.status?.className?.replace(/^UserStatus/, ""), wasOnline: s.status?.wasOnline ? iso(s.status.wasOnline) : undefined })) };
  },

  async resolveUsername(username) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.contacts.ResolveUsername({ username: String(username).replace(/^@/, "") }));
    return { entity: serializeEntity(r.users[0] || r.chats[0]) };
  },
  async resolvePhone(phone) {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.contacts.ResolvePhone({ phone: String(phone).replace(/^\+/, "") }));
    return { entity: serializeEntity(r.users[0] || r.chats[0]) };
  },

  async topPeers({ category = "correspondents", limit = 30 } = {}) {
    const c = await this.ensureAuthorized();
    const flags = { correspondents: { correspondents: true }, bots_pm: { botsPm: true }, bots_inline: { botsInline: true }, groups: { groups: true }, channels: { channels: true }, forward_users: { forwardUsers: true }, forward_chats: { forwardChats: true } };
    const r = await c.invoke(new Api.contacts.GetTopPeers({ ...(flags[category] || flags.correspondents), offset: 0, limit, hash: bigInt.zero }));
    if (r instanceof Api.contacts.TopPeersNotModified || !r.categories) return { category, peers: [] };
    const m = new Map((r.users || []).map((u) => [str(utils.getPeerId(u)), u]));
    for (const ch of r.chats || []) m.set(str(utils.getPeerId(ch)), ch);
    const cat = r.categories[0];
    return { category, peers: (cat?.peers || []).map((p) => ({ peerId: str(utils.getPeerId(p.peer)), name: (m.get(str(utils.getPeerId(p.peer))) && utils.getDisplayName(m.get(str(utils.getPeerId(p.peer))))) || undefined, rating: Math.round(p.rating * 100) / 100 })) };
  },

  async getPrivacy(key = "status_timestamp") {
    const c = await this.ensureAuthorized();
    const K = privacyKeys[key];
    if (!K) throw new Error("key must be one of " + Object.keys(privacyKeys).join(", "));
    const r = await c.invoke(new Api.account.GetPrivacy({ key: new K() }));
    return { key, rules: privacyRule(r.rules) };
  },

  async allPrivacy() {
    const c = await this.ensureAuthorized();
    const out = {};
    for (const [k, K] of Object.entries(privacyKeys)) {
      try {
        const r = await c.invoke(new Api.account.GetPrivacy({ key: new K() }));
        out[k] = privacyRule(r.rules);
      } catch (e) {
        out[k] = "error: " + (e.errorMessage || e.message);
      }
    }
    return { privacy: out };
  },

  async importContacts(contacts) {
    const c = await this.ensureAuthorized();
    const inputs = contacts.map((x, i) => new Api.InputPhoneContact({ clientId: bigInt(i), phone: x.phone, firstName: x.firstName || "", lastName: x.lastName || "" }));
    const r = await c.invoke(new Api.contacts.ImportContacts({ contacts: inputs }));
    return { imported: (r.imported || []).length, users: (r.users || []).map((u) => serializeEntity(u)), retryContacts: (r.retryContacts || []).map(str) };
  },

  async deleteContact(userRef) {
    // Removes a user from YOUR contacts. Not destructive to the account or chats.
    const c = await this.ensureAuthorized();
    const u = await this.resolve(userRef);
    await c.invoke(new Api.contacts.DeleteContacts({ id: [u] }));
    return { ok: true, removedFromContacts: serializeEntity(u) };
  },

  async accountTTL() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetAccountTTL());
    return { selfDestructDays: r.days };
  },

  async globalPrivacy() {
    const c = await this.ensureAuthorized();
    const r = await c.invoke(new Api.account.GetGlobalPrivacySettings());
    return clean({ archiveAndMuteNewNoncontacts: !!r.archiveAndMuteNewNoncontactPeers, keepArchivedUnmuted: !!r.keepArchivedUnmuted, keepArchivedFolders: !!r.keepArchivedFolders, hideReadMarks: !!r.hideReadMarks, newNoncontactPeersRequirePremium: !!r.newNoncontactPeersRequirePremium });
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = (tg) => [
  T("tg_user_full", "Full profile of a user: bio, birthday, common chats, personal channel, call availability, block status.", obj({ user: CHAT }, ["user"]), (a) => tg.userFull(a.user)),
  T("tg_user_photos", "A user's profile photos (ids, dates, whether video).", obj({ user: CHAT, limit: S("number") }, ["user"]), (a) => tg.userPhotos(a.user, a)),
  T("tg_blocked_list", "Users/chats you have blocked.", obj({ limit: S("number") }), (a) => tg.blockedList(a)),
  T("tg_contact_statuses", "Online/last-seen status of all your contacts.", obj({}), () => tg.contactStatuses()),
  T("tg_resolve_username", "Resolve an @username to its user/chat/channel entity.", obj({ username: S("string") }, ["username"]), (a) => tg.resolveUsername(a.username)),
  T("tg_resolve_phone", "Resolve a phone number to a user (must be allowed to find you by phone).", obj({ phone: S("string") }, ["phone"]), (a) => tg.resolvePhone(a.phone)),
  T("tg_top_peers", "Your most-frequent peers by category (correspondents|bots_pm|bots_inline|groups|channels|forward_users|forward_chats).", obj({ category: S("string"), limit: S("number") }), (a) => tg.topPeers(a)),
  T("tg_get_privacy", "Read one privacy setting (status_timestamp, phone_number, profile_photo, forwards, phone_call, added_by_phone, voice_messages, about, birthday, chat_invite).", obj({ key: S("string") }), (a) => tg.getPrivacy(a.key || "status_timestamp")),
  T("tg_all_privacy", "Read all privacy settings at once.", obj({}), () => tg.allPrivacy()),
  T("tg_import_contacts", "Add contacts by phone number (list of {phone, firstName, lastName}).", obj({ contacts: { type: "array", items: { type: "object" } } }, ["contacts"]), (a) => tg.importContacts(a.contacts), true),
  T("tg_delete_contact", "Remove a user from YOUR contacts (does not delete the chat or block them).", obj({ user: CHAT }, ["user"]), (a) => tg.deleteContact(a.user), true),
  T("tg_account_ttl", "Your account self-destruct period (days of inactivity before deletion).", obj({}), () => tg.accountTTL()),
  T("tg_global_privacy", "Global privacy settings (archive new non-contacts, hide read marks, require premium to DM…).", obj({}), () => tg.globalPrivacy()),
];
