# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `tg_send_rich` and `tg_read_rich`: rich messages, i.e. articles with headings,
  lists, quotes and pictures between paragraphs. `tg_read_messages` shows them as
  `MessageMediaUnsupported`, because GramJS 2.26 stops at layer 198.
- `src/tl-modern.js`: a small schema‑driven TL codec that sends single requests with
  layer 237 over the existing GramJS connection. No new dependencies.

## [1.0.0] — 2026-09-13

Initial public release.

### Added
- **Telegram layer (`tg_*`, 179 tools)** over MTProto (GramJS): dialogs, unread,
  global and in‑chat search, full history export, media download; send/edit/delete/
  forward/react/pin; polls, stickers, GIFs, dice, location, contacts, albums,
  video‑notes, view‑once; scheduled messages; reactions & readers lists;
  translation; comment threads; drafts; folders; contacts & privacy; account,
  sessions & profile; channel statistics; bots & inline bots; stories; and a
  read‑only raw MTProto escape hatch.
- **AyuGram layer (`ayu_*`, 15 tools)**: read the local `ayudata.db` deleted/edited
  message archive with search, timeline, export, top‑dialogs/deleters; launch the
  app and open chats via `tg://` deep links.
- **Windows power layer (3× `ayu_*` + 3× `system_*`)**: anti‑throttle for AyuGram
  while minimized and sleep‑prevention toggles.
- 200 tools total (146 read / 54 write).
- **Multi‑account** support with per‑account sessions and `tg_use_account`.
- Interactive login (`node src/login.js`) and tool‑driven login flow.
- Optional `tdata` import/export helpers under `tools/` (see `docs/tdata-import.md`).
- Offline self‑test (`npm test`) covering the queue, tool registry, AyuGram DB
  access, and MCP boot.

### Security / safety
- No destructive account operations (no account/group/channel deletion, no
  leaving, no deleting others' messages, no admin grants, no session termination).
- `tg_raw` restricted to read‑only query methods.
- Human‑like rate‑limited write queue with `FLOOD_WAIT` backoff.
- Session/config kept outside the repo and in `.gitignore`.

### Hardening & packaging
- `node:sqlite` is now loaded lazily/guarded: the server and all cross‑platform
  `tg_*` tools start even on Node < 24 / where SQLite is unavailable; only the
  AyuGram archive tools require it and return a clear error otherwise.
- Lowered the engine floor to Node ≥ 18 for the Telegram layer (AyuGram archive
  still wants Node 24+).
- Tool descriptions no longer embed an absolute home path (use `~/…`).
- Added GitHub Actions CI (offline self‑test on Node 20/22/24), an npm `files`
  allow‑list, an `npm run docs` generator for `TOOLS.md`, and `.editorconfig`.
