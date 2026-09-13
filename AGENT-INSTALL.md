# AGENT-INSTALL — setup notes for AI agents

Instructions for an AI agent (Claude Code or similar) installing and operating this
server on the user's machine. Be precise; do not fabricate credentials or codes.

## Preconditions (check first)
- `node --version` ≥ **18** for the `tg_*` tools. The `ayu_*` archive tools additionally need **Node 24+** (or 22.5+ with `--experimental-sqlite`) for `node:sqlite`; if it's missing the server still starts and `tg_*` works, only the AyuGram DB tools error.
- `npm` available. Windows is required for the `ayu_*` / `system_*` tools; the `tg_*` layer is cross‑platform.

## Install
```
npm install
```
Run from the repository root. No build step.

## Credentials — REQUIRES THE HUMAN
1. The user must create a Telegram **`api_id` + `api_hash`** at <https://my.telegram.org> → *API development tools*. You cannot obtain these yourself. Ask for them; never invent them.
2. Store them: call the `tg_configure` tool with `{apiId, apiHash}` (or set env `TG_API_ID` / `TG_API_HASH`). They are written to `~/.telegram-mcp/config.json`.

## Log in — REQUIRES THE HUMAN for the code / 2FA
Preferred (tool‑driven) flow:
1. `tg_login_start {phone}` — international format, e.g. `+3161…`.
2. Telegram sends a login **code** to the user's other logged‑in app (or SMS). **Ask the user for it**, then call `tg_login_code {code}`.
3. If the account has two‑step verification, call `tg_login_password {password}` with the password the user gives you.

Alternative: tell the user to run `node src/login.js` in a terminal and enter the details themselves.

The session is saved to `~/.telegram-mcp/session-<id>.txt`. **This file is full access to the account — never print it, upload it, commit it, or send it anywhere.**

## Register as an MCP server
```
claude mcp add --scope user telegram -- node <ABSOLUTE_PATH>/src/server.js
```
Any MCP client works over stdio: run `node src/server.js`.

## Verify
- `node src/selftest.js` — offline; must report **200 tools** and "ALL CHECKS PASSED".
- `node src/cli.js tg_status` — should show `authorized: true` after login.
- `node src/cli.js tg_list_accounts` — lists configured accounts.

## Operating rules (follow these)
- **Never** exfiltrate or display the session/config files.
- This is a **userbot**: keep write volume low and human‑like (writes are already queued at 1.5–4 s, ≤20/min). Do not spam, mass‑message, or scrape other users. Respect the Telegram ToS and the user's laws.
- The AyuGram tools read locally‑stored messages other people deleted — treat that data as private; only surface what the user asked for.
- There are intentionally **no** destructive tools (no account/group/channel deletion, no leaving, no deleting others' messages, no admin grants, no session termination). `tg_raw` is read‑only. Do not try to route around this.
- For anything outward‑facing or irreversible, confirm with the user first.

## Multi‑account
Configure several accounts; switch the active one with `tg_use_account {userId}`. Sessions are per‑account.

## Optional: import an existing `tdata` folder
Advanced, needs Python 3.12 + `opentele`. See [`docs/tdata-import.md`](docs/tdata-import.md).

## Troubleshooting
- "node:sqlite" errors → Node < 22.5; upgrade Node.
- "Not logged in" → run the login flow; the code must come from the human.
- `FLOOD_WAIT` → Telegram rate limit; the server backs off. Slow down; do not retry in a loop.
- Full tool list with descriptions: [`TOOLS.md`](TOOLS.md).
