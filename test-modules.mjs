// Live test of the read-heavy modules on the INDEPENDENT account (no AyuGram
// interference). Distinguishes real code errors from expected API restrictions.
import { callTool, tg } from "./src/tools.js";
process.removeAllListeners("warning");
if (process.env.TG_ACCOUNT) await callTool("tg_use_account", { userId: process.env.TG_ACCOUNT });
const J = (r) => { try { return JSON.parse(r.text); } catch { return r.text; } };

// Errors that are legitimate API restrictions, not bugs in our code.
const OK_ERR = /ADMIN|PREMIUM|BROADCAST_FORBIDDEN|CHAT_ADMIN_REQUIRED|PEER_ID_INVALID|MSG_ID_INVALID|USERNAME_NOT_OCCUPIED|not a |Not a |no media|has no |CHANNEL_PRIVATE|PARTICIPANT|STATS|FRESH_|CHAT_SEND|USER_ALREADY|BOT_|PHONE_NOT|GEO|EMPTY|NEED_|has been forbidden|PUBLIC|Message not found|Not a group|Only|Only groups|no discussion|USER_BOT/i;
// Errors that ARE our bugs.
const CODE_ERR = /is not a function|Cannot read|undefined|TypeError|ReferenceError|is not defined|Unknown method|Cannot find|reading '|constructor/i;

let bugs = 0, restricted = 0, passed = 0;
const step = async (tool, args = {}) => {
  const r = await callTool(tool, args);
  if (r.ok) { passed++; console.log(`PASS ${tool}`); return J(r); }
  if (CODE_ERR.test(r.text)) { bugs++; console.log(`BUG  ${tool}: ${r.text.replace(/\s+/g,' ').slice(0,130)}`); }
  else if (OK_ERR.test(r.text)) { restricted++; console.log(`~api ${tool}: ${r.text.slice(0,70)}`); }
  else { bugs++; console.log(`BUG? ${tool}: ${r.text.replace(/\s+/g,' ').slice(0,130)}`); }
  return J(r);
};

const CH = process.env.TG_TEST_CHANNEL || "telegram"; // public broadcast channel
const GROUP = process.env.TG_TEST_USER || "@telegram"; // any public user/channel
const BOT = process.env.TG_TEST_BOT || "@BotFather";   // a public bot

// chats
await step("tg_admins", { chat: CH });
await step("tg_participant", { chat: CH, user: "me" });
await step("tg_bot_members", { chat: CH });
await step("tg_online_count", { chat: CH });
await step("tg_chat_invite", { chat: CH });
await step("tg_check_invite", { link: "https://t.me/+abcdef1234567" });
await step("tg_admin_log", { chat: CH });
await step("tg_common_chats", { user: BOT });
await step("tg_peer_settings", { chat: BOT });
await step("tg_groups_for_discussion", {});
await step("tg_inactive_channels", {});
await step("tg_pinned_dialogs", {});
await step("tg_resolve_link", { link: "https://t.me/telegram" });
await step("tg_get_chats", { refs: ["me", "@telegram", BOT] });
await step("tg_chat_photos", { chat: BOT });
// contacts
await step("tg_user_full", { user: BOT });
await step("tg_user_photos", { user: BOT });
await step("tg_blocked_list", {});
await step("tg_contact_statuses", {});
await step("tg_resolve_username", { username: "telegram" });
await step("tg_top_peers", { category: "correspondents" });
await step("tg_get_privacy", { key: "phone_number" });
await step("tg_all_privacy", {});
await step("tg_account_ttl", {});
await step("tg_global_privacy", {});
// account
await step("tg_sessions", {});
await step("tg_web_sessions", {});
await step("tg_check_username", { username: "this_is_probably_free_xyz_" + Date.now() });
await step("tg_notify_settings", {});
await step("tg_content_settings", {});
await step("tg_themes", {});
await step("tg_chat_themes", {});
await step("tg_wallpapers", {});
await step("tg_connected_bots", {});
// discovery
await step("tg_stickers_by_emoji", { emoji: "😀" });
await step("tg_all_sticker_sets", {});
await step("tg_search_sticker_sets", { query: "cat" });
await step("tg_featured_stickers", {});
await step("tg_recent_stickers", {});
await step("tg_faved_stickers", {});
await step("tg_archived_stickers", {});
await step("tg_saved_gifs", {});
await step("tg_peer_stories", { chat: CH });
await step("tg_all_stories", {});
await step("tg_webpage_preview", { text: "check https://telegram.org" });
await step("tg_countries_list", {});
await step("tg_sponsored_messages", { chat: CH });
await step("tg_suggested_folders", {});
await step("tg_dialog_counters", { chat: "me" });
// folders
await step("tg_folder_contents", { id: 1 });
await step("tg_recent_locations", { chat: "me" });
await step("tg_can_edit_message", { chat: "me", messageId: 1 });
// stats
await step("tg_channel_stats", { chat: CH });
await step("tg_unread_marks", {});
// extra
await step("tg_message_by_link", { link: "https://t.me/telegram/100" });
await step("tg_pinned_messages", { chat: CH });
await step("tg_resolve_ids", { refs: ["me", "@telegram"] });
// more
await step("tg_history_context", { chat: CH, messageId: 100, radius: 3 });
await step("tg_chat_permissions", { chat: CH });
await step("tg_last_seen", { user: BOT });
await step("tg_is_online", { user: BOT });
await step("tg_scheduled_count", { chat: "me" });
await step("tg_search_hashtag", { tag: "news" });
await step("tg_languages", {});
await step("tg_nearest_dc", {});
await step("tg_reactions_summary", { chat: CH, messageId: 100 });
await step("tg_emoji_keywords", { langCode: "en" });
await step("tg_member_count", { chat: CH });
await step("tg_default_reactions", {});
await step("tg_support_info", {});
// power / system (no account)
await step("system_power_status", {});
await step("ayu_status", {});
await step("ayu_timeline", { limit: 3 });
await step("ayu_deletions_by_day", { days: 5 });

console.log(`\nPASSED ${passed}  ~api ${restricted}  BUGS ${bugs}`);
try { await tg.client?.disconnect(); } catch {}
process.exit(bugs ? 1 : 0);
