# Tool reference

All **202 tools** exposed by `tayugram-mcp` (147 read, 55 write). Write tools are marked **✎** and are paced through the rate‑limited queue; everything else is read‑only. Generated from the source registry.

Argument conventions: `chat` accepts `@username`, a numeric id (users positive, channels `-100…`), `+phone`, a `t.me/…` link, `me` (Saved Messages), or part of a dialog title. See the [README](README.md) for setup.


## Core Telegram (setup, accounts, dialogs, messages, search, media)

1. **`tg_status`** — Connection and login state: credentials configured?, session present?, authorized?, who am I, pending login stage. Call this first.
2. **`tg_configure`** — Store Telegram API credentials (api_id + api_hash from https://my.telegram.org → API development tools) and optionally the AyuGram folder. Saved to ~/.telegram-mcp/config.json (override the folder with TG_DATA_DIR).
3. **`tg_login_start`** — Start logging in with a phone number (international format, e.g. +31612345678). Telegram sends a code to your other logged-in app (AyuGram) or by SMS. Then call tg_login_code.  _(required: `phone`)_
4. **`tg_login_code`** — Submit the login code Telegram sent. If the account has two-step verification you will be asked for the password next (tg_login_password).  _(required: `code`)_
5. **`tg_login_password`** — Submit the two-step verification (cloud) password to finish login.  _(required: `password`)_
6. **`tg_list_accounts`** — Accounts configured in this MCP (sessions are stored per account) and which one is active.
7. **`tg_use_account`** — Switch the active account by user id (see tg_list_accounts). Nothing is logged out.  _(required: `userId`)_
8. **`tg_whoami`** — The logged-in account (id, name, username, phone, premium).
9. **`tg_list_dialogs`** — List chats (dialogs) like the sidebar: id, title, kind (user/bot/group/supergroup/channel), unread counts, pinned/archived/muted, last message preview.
10. **`tg_list_unread`** — Chats with unread messages or mentions, most recent first.
11. **`tg_find_chat`** — Find a chat/user by partial title or username: first among your dialogs, then via Telegram global search.  _(required: `query`)_
12. **`tg_get_chat`** — Full info about a chat or user: bio/about, member count, username, pinned message id, invite link, last seen…  _(required: `chat`)_
13. **`tg_read_messages`** — Read recent messages of a chat (oldest→newest). Each: id, date, sender, text, media summary, reply/forward info, reactions, views. Supports paging (offsetId), text search inside the chat, sender filter, media filters and forum topics (replyTo=topic id).  _(required: `chat`)_
14. **`tg_get_messages`** — Fetch specific messages by id (with formatting entities).  _(required: `chat`, `ids`)_
15. **`tg_load_history`** — Download a chat's full history (up to maxMessages, default 5000) oldest→newest. Pass saveTo to write the JSON dump to a file; inline result is capped to the newest 500. Heavier read.  _(required: `chat`)_
16. **`tg_search_global`** — Search text across ALL your chats (Telegram server-side search).  _(required: `query`)_
17. **`tg_list_contacts`** — Your contact list (id, name, username, phone, last seen).
18. **`tg_list_members`** — Members of a group/supergroup/channel (admins only for big channels). Optional name search.  _(required: `chat`)_
19. **`tg_list_folders`** — Your chat folders (dialog filters) with ids and titles.
20. **`tg_download_media`** — Download the media (photo/video/document/voice/sticker) of a message to a folder. Returns the saved path.  _(required: `chat`, `messageId`)_
21. **`tg_download_profile_photo`** — Save a user's/chat's profile photo to a folder.  _(required: `chat`)_
22. **`tg_send_message`** ✎ — Send a text message. Optional reply, parse mode (md|html), silent, scheduled send (ISO time), link preview toggle.  _(required: `chat`, `text`)_
23. **`tg_send_file`** ✎ — Send a file from disk (photo/video auto-detected; asDocument to send as file; voice for a voice note from an .ogg/opus).  _(required: `chat`, `filePath`)_
24. **`tg_edit_message`** ✎ — Edit the text of your own message.  _(required: `chat`, `messageId`, `text`)_
25. **`tg_delete_messages`** ✎ — Delete messages by id. revoke=true (default) deletes for everyone where allowed; false deletes only for you.  _(required: `chat`, `ids`)_
26. **`tg_forward_messages`** ✎ — Forward messages from one chat to another (dropAuthor hides the original sender).  _(required: `fromChat`, `ids`, `toChat`)_
27. **`tg_react`** ✎ — React to a message with an emoji (e.g. 👍 ❤️ 🔥). Empty emoji removes your reaction.  _(required: `chat`, `messageId`)_
28. **`tg_pin_message`** ✎ — Pin (or unpin with unpin:true) a message in a chat.  _(required: `chat`, `messageId`)_
29. **`tg_mark_read`** ✎ — Mark a chat as read (all, or up to maxId). Note: AyuGram ghost mode does not apply here — this really sends read receipts.  _(required: `chat`)_
30. **`tg_set_typing`** ✎ — Show a typing/recording indicator in a chat for a few seconds.  _(required: `chat`)_
31. **`tg_mute_chat`** ✎ — Mute a chat for N hours (default 8), forever, or unmute.  _(required: `chat`)_
32. **`tg_archive_chat`** ✎ — Move a chat to the Archive (or back with unarchive:true).  _(required: `chat`)_
33. **`tg_pin_chat`** ✎ — Pin a chat to the top of the list (or unpin).  _(required: `chat`)_
34. **`tg_block_user`** ✎ — Block (or unblock) a user.  _(required: `user`)_
35. **`tg_add_contact`** ✎ — Add a user to contacts (optionally with a custom name).  _(required: `user`)_
36. **`tg_update_profile`** ✎ — Change your first/last name or bio.
37. **`tg_set_online`** ✎ — Set your online status (true=online, false=offline).  _(required: `online`)_
38. **`tg_send_poll`** ✎ — Send a poll (or quiz with correctIndex).  _(required: `chat`, `question`, `answers`)_
39. **`tg_vote`** ✎ — Vote in a poll (option indexes, 0-based).  _(required: `chat`, `messageId`, `options`)_
40. **`tg_raw`** — Read-only escape hatch: invoke an MTProto query method by name (only Get*/Search*/Check*/Resolve*/Load* are allowed), e.g. namespace 'messages', method 'GetPeerDialogs'. String values in peer/channel/id/user params are resolved to input peers automatically.  _(required: `method`)_
41. **`ayu_status`** — AyuGram Desktop on this PC: folder, running?, version, number of accounts, ayudata.db size and archive counts (deleted/edited messages), archiving and ghost-mode settings.
42. **`ayu_settings`** — Read AyuGram's ayu_settings.json (ghost mode, marks, UI toggles…).
43. **`ayu_deleted_messages`** — Messages that were DELETED by others but preserved by AyuGram (local ayudata.db). Filter by chat (dialogId as AyuGram stores it: users positive, groups/channels negative; -100… ids are accepted), sender (fromId), account, date range, text substring. resolveNames=true asks the live Telegram session for chat/sender names.
44. **`ayu_edited_messages`** — Previous versions of messages that were EDITED, preserved by AyuGram (local ayudata.db). Same filters as ayu_deleted_messages.
45. **`ayu_top_dialogs`** — Which chats have the most archived deleted (or edited) messages in AyuGram's database.
46. **`ayu_message_history`** — Everything AyuGram archived for ONE message id in a chat: deleted copy and/or all edit versions, oldest first.  _(required: `dialogId`, `messageId`)_
47. **`ayu_launch`** — Start AyuGram (or bring its window to front if already running).
48. **`ayu_open_chat`** — Open a chat (optionally at a message) in the AyuGram window via tg:// deep link: username, phone, channelId+messageId (private channels), userId, or a t.me/tg:// URL.

## Messages, media, polls, bots & Saved Messages

49. **`tg_send_sticker`** ✎ — Send a sticker from a sticker set (by set short name, e.g. 'AnimatedEmojies') chosen by index or by emoji.  _(required: `chat`, `set`)_
50. **`tg_sticker_set`** — List stickers of a set (index, emoji, id). Use with tg_send_sticker.  _(required: `set`)_
51. **`tg_send_dice`** ✎ — Send an animated dice/dart/basketball/football/bowling/slot (🎲 🎯 🏀 ⚽ 🎳 🎰). Returns the rolled value.  _(required: `chat`)_
52. **`tg_send_location`** ✎ — Send a location (or a venue if title is given).  _(required: `chat`, `lat`, `long`)_
53. **`tg_send_contact`** ✎ — Send a contact card.  _(required: `chat`, `phone`, `firstName`)_
54. **`tg_send_album`** ✎ — Send several photos/videos as one album (2–10 files).  _(required: `chat`, `filePaths`)_
55. **`tg_send_video_note`** ✎ — Send a round video message from an .mp4 file.  _(required: `chat`, `filePath`)_
56. **`tg_send_view_once`** ✎ — Send a self-destructing (view once, or ttlSeconds) photo/video to a private chat.  _(required: `chat`, `filePath`)_
57. **`tg_reply_with_quote`** ✎ — Reply to a message quoting a specific part of its text (quoteText must be a substring of the original).  _(required: `chat`, `messageId`, `text`)_
58. **`tg_list_scheduled`** — List messages scheduled in a chat (id, time, text).  _(required: `chat`)_
59. **`tg_send_scheduled_now`** ✎ — Send scheduled messages immediately.  _(required: `chat`, `ids`)_
60. **`tg_delete_scheduled`** ✎ — Delete (cancel) scheduled messages you created.  _(required: `chat`, `ids`)_
61. **`tg_edit_scheduled`** ✎ — Edit the text (and optionally the time) of a scheduled message.  _(required: `chat`, `id`, `text`)_
62. **`tg_message_link`** — Get the public t.me link of a channel/supergroup message.  _(required: `chat`, `messageId`)_
63. **`tg_reactions_list`** — Who reacted to a message with what (groups/channels).  _(required: `chat`, `messageId`)_
64. **`tg_read_participants`** — Who has read a message (small groups, and private chats where read dates are visible).  _(required: `chat`, `messageId`)_
65. **`tg_translate`** — Translate messages (chat + messageIds) or arbitrary text with Telegram's translator.
66. **`tg_get_replies`** — Comments/replies thread of a channel post or forum message.  _(required: `chat`, `messageId`)_
67. **`tg_discussion_message`** — Find the discussion-group message that mirrors a channel post (to read/post comments).  _(required: `chat`, `messageId`)_
68. **`tg_save_draft`** ✎ — Save a draft in a chat (visible in all your clients).  _(required: `chat`, `text`)_
69. **`tg_clear_draft`** ✎ — Clear the draft of a chat.  _(required: `chat`)_
70. **`tg_list_drafts`** — All unsent drafts across chats.
71. **`tg_search_counters`** — How many photos/videos/documents/links/music/voice/gifs/geo/contacts/round videos/pinned a chat has.  _(required: `chat`)_
72. **`tg_messages_around_date`** — Jump to a date: messages sent just before the given ISO date.  _(required: `chat`, `date`)_
73. **`tg_unread_mentions`** — Unread @mentions of you in a chat.  _(required: `chat`)_
74. **`tg_unread_reactions`** — Messages with unread reactions to you in a chat.  _(required: `chat`)_
75. **`tg_read_mentions_reactions`** ✎ — Clear unread mentions and reactions counters in a chat.  _(required: `chat`)_
76. **`tg_mark_unread`** ✎ — Mark a chat as unread (or remove the unread mark with unread:false).  _(required: `chat`)_
77. **`tg_poll_results`** — Current results of a poll message.  _(required: `chat`, `messageId`)_
78. **`tg_poll_votes`** — Who voted for what in a public poll.  _(required: `chat`, `messageId`)_
79. **`tg_retract_vote`** ✎ — Retract your vote in a poll.  _(required: `chat`, `messageId`)_
80. **`tg_close_poll`** ✎ — Close (stop) a poll you created.  _(required: `chat`, `messageId`)_
81. **`tg_get_buttons`** — List the inline/keyboard buttons of a (bot) message with row/col/text/data/url.  _(required: `chat`, `messageId`)_
82. **`tg_click_button`** ✎ — Press an inline button of a bot message by row/col, by text, or by callback data.  _(required: `chat`, `messageId`)_
83. **`tg_bot_info`** — Description and command list of a bot.  _(required: `bot`)_
84. **`tg_start_bot`** ✎ — Send /start to a bot (optionally with a deep-link parameter).  _(required: `bot`)_
85. **`tg_inline_query`** — Query an inline bot (e.g. @gif, @pic, @vid) and get result ids.  _(required: `bot`, `query`)_
86. **`tg_send_inline_result`** ✎ — Send one result of a previous tg_inline_query to a chat.  _(required: `chat`, `queryId`, `resultId`)_
87. **`tg_message_views`** — View/forward/reply counts of channel posts.  _(required: `chat`, `ids`)_
88. **`tg_available_reactions`** — Reactions allowed globally (no chat) or in a specific chat.
89. **`tg_recent_reactions`** — Your recently used (or top) reactions.
90. **`tg_saved_dialogs`** — Saved Messages sub-chats (grouped by original sender).
91. **`tg_saved_history`** — Saved Messages that were forwarded from a specific chat/user.  _(required: `chat`)_
92. **`tg_saved_tags`** — Your Saved Messages reaction tags.
93. **`tg_download_all_media`** — Download the latest N media of a type from a chat into a folder.  _(required: `chat`)_

## Chats, groups & channels

94. **`tg_admins`** — List admins of a group/channel with their roles and admin rights.  _(required: `chat`)_
95. **`tg_participant`** — A single member's status in a group/channel (member/admin/creator/banned, rights, join date).  _(required: `chat`, `user`)_
96. **`tg_kicked_members`** — Banned/removed members of a supergroup/channel (admin view).  _(required: `chat`)_
97. **`tg_bot_members`** — Bots that are members of a group/channel.  _(required: `chat`)_
98. **`tg_online_count`** — How many members are online in a group/channel right now.  _(required: `chat`)_
99. **`tg_chat_invite`** — Read the existing primary invite link of a group/channel (does not create or rotate).  _(required: `chat`)_
100. **`tg_check_invite`** — Inspect an invite link/hash without joining (title, member count, whether you're already in).  _(required: `link`)_
101. **`tg_admin_log`** — Recent admin/events log of a supergroup/channel (admin view).  _(required: `chat`)_
102. **`tg_common_chats`** — Groups/channels you have in common with a user.  _(required: `user`)_
103. **`tg_peer_settings`** — Bar settings for a chat (can report spam / add contact / block, auto-archived…).  _(required: `chat`)_
104. **`tg_groups_for_discussion`** — Groups you own that can be linked as a channel's discussion group.
105. **`tg_inactive_channels`** — Channels/supergroups you're in that have been inactive (candidates to leave).
106. **`tg_pinned_dialogs`** — Pinned chats (optionally in the archive folder=1).
107. **`tg_resolve_link`** — Resolve a t.me link / @username / invite link to the entity or invite info.  _(required: `link`)_
108. **`tg_get_chats`** — Resolve several chat references at once to their entities.  _(required: `refs`)_
109. **`tg_chat_photos`** — List a user's profile photos (ids/dates).  _(required: `chat`)_

## Contacts, users & privacy

110. **`tg_user_full`** — Full profile of a user: bio, birthday, common chats, personal channel, call availability, block status.  _(required: `user`)_
111. **`tg_user_photos`** — A user's profile photos (ids, dates, whether video).  _(required: `user`)_
112. **`tg_blocked_list`** — Users/chats you have blocked.
113. **`tg_contact_statuses`** — Online/last-seen status of all your contacts.
114. **`tg_resolve_username`** — Resolve an @username to its user/chat/channel entity.  _(required: `username`)_
115. **`tg_resolve_phone`** — Resolve a phone number to a user (must be allowed to find you by phone).  _(required: `phone`)_
116. **`tg_top_peers`** — Your most-frequent peers by category (correspondents|bots_pm|bots_inline|groups|channels|forward_users|forward_chats).
117. **`tg_get_privacy`** — Read one privacy setting (status_timestamp, phone_number, profile_photo, forwards, phone_call, added_by_phone, voice_messages, about, birthday, chat_invite).
118. **`tg_all_privacy`** — Read all privacy settings at once.
119. **`tg_import_contacts`** ✎ — Add contacts by phone number (list of {phone, firstName, lastName}).  _(required: `contacts`)_
120. **`tg_delete_contact`** ✎ — Remove a user from YOUR contacts (does not delete the chat or block them).  _(required: `user`)_
121. **`tg_account_ttl`** — Your account self-destruct period (days of inactivity before deletion).
122. **`tg_global_privacy`** — Global privacy settings (archive new non-contacts, hide read marks, require premium to DM…).

## Account, sessions & profile

123. **`tg_sessions`** — List active login sessions/devices on your account (read-only; this MCP never terminates sessions, so AyuGram stays logged in).
124. **`tg_web_sessions`** — List active web/bot login sessions.
125. **`tg_set_username`** ✎ — Set your public @username.  _(required: `username`)_
126. **`tg_check_username`** — Check whether a @username is available.  _(required: `username`)_
127. **`tg_set_profile_photo`** ✎ — Set your profile photo from an image file.  _(required: `filePath`)_
128. **`tg_notify_settings`** — Notification settings for a chat, or for all users if no chat given.
129. **`tg_content_settings`** — Whether sensitive content is enabled for your account.
130. **`tg_themes`** — Cloud chat themes saved on your account.
131. **`tg_chat_themes`** — Available per-chat emoji themes.
132. **`tg_wallpapers`** — Available chat wallpapers.
133. **`tg_connected_bots`** — Business bots connected to your account.
134. **`tg_set_emoji_status`** ✎ — Set (or clear, with no documentId) your premium emoji status.

## Stickers, GIFs, stories & discovery

135. **`tg_stickers_by_emoji`** — Sticker suggestions for an emoji.  _(required: `emoji`)_
136. **`tg_all_sticker_sets`** — Your installed sticker sets.
137. **`tg_search_sticker_sets`** — Search public sticker sets by name.  _(required: `query`)_
138. **`tg_featured_stickers`** — Trending/featured sticker sets.
139. **`tg_recent_stickers`** — Your recently used stickers.
140. **`tg_faved_stickers`** — Your favorite stickers.
141. **`tg_archived_stickers`** — Your archived sticker sets.
142. **`tg_install_sticker_set`** ✎ — Install (or uninstall) a sticker set by short name.  _(required: `shortName`)_
143. **`tg_saved_gifs`** — Your saved GIFs.
144. **`tg_fave_sticker`** ✎ — Add (or remove) the sticker in a message to your favorites.  _(required: `chat`, `messageId`)_
145. **`tg_peer_stories`** — Active stories of a user/channel.  _(required: `chat`)_
146. **`tg_all_stories`** — Stories feed: peers that have active stories.
147. **`tg_stories_by_id`** — Specific stories of a peer by id.  _(required: `chat`, `ids`)_
148. **`tg_webpage_preview`** — Preview the link/web page that a text would generate.  _(required: `text`)_
149. **`tg_countries_list`** — Telegram's country + calling-code list.
150. **`tg_sponsored_messages`** — Sponsored messages shown in a channel.  _(required: `chat`)_
151. **`tg_suggested_folders`** — Suggested chat folders Telegram offers.
152. **`tg_dialog_counters`** — Unread/mention/reaction counters and top message for a chat.  _(required: `chat`)_

## Folders & message metadata

153. **`tg_folder_contents`** — The chats included/excluded/pinned in a folder and its filter flags.  _(required: `id`)_
154. **`tg_create_folder`** ✎ — Create a chat folder with optional included/excluded chats and type flags.  _(required: `title`)_
155. **`tg_delete_folder`** ✎ — Delete a chat folder (chats are not affected).  _(required: `id`)_
156. **`tg_folder_add_chats`** ✎ — Add chats to a folder's include (or exclude) list.  _(required: `id`, `chats`)_
157. **`tg_reorder_folders`** ✎ — Reorder folders by their id order.  _(required: `order`)_
158. **`tg_recent_locations`** — Recently shared live/static locations in a chat.  _(required: `chat`)_
159. **`tg_outbox_read_date`** — When your outgoing message was read (private chats, if visible).  _(required: `chat`, `messageId`)_
160. **`tg_can_edit_message`** — Whether a message can still be edited.  _(required: `chat`, `messageId`)_

## Statistics

161. **`tg_channel_stats`** — Statistics for a channel/supergroup you administer (followers, views, shares, reactions, growth).  _(required: `chat`)_
162. **`tg_message_stats`** — Availability of statistics for a specific channel post.  _(required: `chat`, `messageId`)_
163. **`tg_message_public_forwards`** — Public channels/messages that forwarded a given channel post.  _(required: `chat`, `messageId`)_
164. **`tg_unread_marks`** — Chats you manually marked as unread.

## Helpers & bulk actions

165. **`tg_message_by_link`** — Fetch a message from a t.me link (public or private t.me/c/…).  _(required: `link`)_
166. **`tg_copy_messages`** ✎ — Copy messages to another chat without the 'forwarded from' header.  _(required: `fromChat`, `ids`, `toChat`)_
167. **`tg_unpin_all`** ✎ — Unpin all pinned messages in a chat.  _(required: `chat`)_
168. **`tg_pinned_messages`** — List the pinned messages of a chat.  _(required: `chat`)_
169. **`tg_export_chat`** — Export a chat's full history to a JSON file in your Telegram LOGS folder.  _(required: `chat`)_
170. **`tg_delete_my_messages`** ✎ — Delete ONLY your own messages in a chat (optionally only those containing a substring). Never touches other people's messages.  _(required: `chat`)_
171. **`tg_resolve_ids`** — Resolve several chat references to numeric peer ids.  _(required: `refs`)_

## Power-user reads

172. **`tg_history_context`** — Messages surrounding a specific message id (radius before and after) — see the conversation around a quote.  _(required: `chat`, `messageId`)_
173. **`tg_chat_permissions`** — Default member permissions (banned rights), slowmode and join settings of a group/channel.  _(required: `chat`)_
174. **`tg_last_seen`** — A user's online status and last-seen time.  _(required: `user`)_
175. **`tg_is_online`** — Quick check whether a user is online right now.  _(required: `user`)_
176. **`tg_scheduled_count`** — How many scheduled messages a chat has.  _(required: `chat`)_
177. **`tg_pin_multiple`** ✎ — Pin several messages at once.  _(required: `chat`, `ids`)_
178. **`tg_search_hashtag`** — Search a #hashtag across your chats.  _(required: `tag`)_
179. **`tg_nearby`** — People and groups near a lat/long (People Nearby).  _(required: `lat`, `long`)_
180. **`tg_languages`** — Available Telegram interface languages.
181. **`tg_nearest_dc`** — Your country and nearest Telegram data center.
182. **`tg_reactions_summary`** — Reaction counts on a message (and which are yours).  _(required: `chat`, `messageId`)_
183. **`tg_emoji_keywords`** — Emoji search keywords for a language (emoji ↔ words).
184. **`tg_member_count`** — Member (and online) count of a group/channel.  _(required: `chat`)_
185. **`tg_default_reactions`** — Default reaction tags suggested for Saved Messages.
186. **`tg_support_info`** — Telegram's official support account.
187. **`tg_forward_to_saved`** ✎ — Quickly forward messages from a chat to your Saved Messages.  _(required: `fromChat`, `ids`)_

## AyuGram archive (extended)

188. **`ayu_search`** — Full-text search across BOTH deleted and edited archives (AyuGram local DB). Optional dialog/account filter.  _(required: `text`)_
189. **`ayu_timeline`** — Merged newest-first timeline of deleted + edited messages (optionally one dialog/account/since date).
190. **`ayu_deleted_media`** — Deleted messages that carried media; mediaPath is set if AyuGram saved the file locally.
191. **`ayu_deletions_by_day`** — How many messages were deleted per day (last N days), for a dialog or everything.
192. **`ayu_top_deleters`** — Who deleted the most messages (by sender id) in a dialog or overall.
193. **`ayu_export_dialog`** — Export all archived deleted + edited messages of a dialog to a JSON file in your Telegram LOGS folder.  _(required: `dialogId`)_
194. **`ayu_open_deleted`** — Open the chat of an archived message in the AyuGram window (via tg:// deep link) so you can see context.  _(required: `dialogId`)_

## AyuGram anti-throttle & system power

195. **`ayu_unthrottle`** — Disable Windows power throttling (EcoQoS/efficiency mode) for AyuGram and raise its priority, so it stays responsive while minimized. No admin needed.
196. **`ayu_keep_responsive`** — Start a background supervisor that re-applies the anti-throttle to AyuGram every intervalSec seconds (Windows re-throttles each time a window is minimized). Also the recommended fix for AyuGram lagging while minimized.
197. **`ayu_stop_supervisor`** — Stop the anti-throttle supervisor.
198. **`system_prevent_sleep`** — Block the PC from sleeping while this MCP runs (keepDisplay:true also keeps the screen on). Lets you leave the machine working overnight without an autoclicker.
199. **`system_allow_sleep`** — Re-allow normal system sleep.
200. **`system_power_status`** — Whether sleep is blocked, AyuGram's pids, and the anti-throttle supervisor state.

## Rich messages

201. **`tg_read_rich`** — Read a rich message (article with headings, lists and pictures inside the text) that tg_read_messages shows as MessageMediaUnsupported.  _(required: `chat`, `messageId`)_
202. **`tg_send_rich`** ✎ — Send a rich message (article). blocks: [{type:'h1'..'h6'|'p'|'quote'|'footer', text}, {type:'list', items:[text]}, {type:'photo', filePath, caption}, {type:'slideshow', filePaths, caption}, {type:'details', text, open, blocks}, {type:'divider'}]. Text supports **bold**, __italic__, `code`, [label](url).  _(required: `chat`, `blocks`)_

---
_Total: 202 tools (147 read, 55 write). Regenerate with `node tools/gen-tools-md.mjs`._
