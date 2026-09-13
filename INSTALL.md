# Installation (for people)

A simple step‑by‑step. Should take about five minutes.

## 1. Install Node.js 22.5 or newer

Check what you have:

```
node --version
```

Node **18 or newer** is enough for the Telegram tools. For the AyuGram archive tools you want **Node 24+** (they use Node's built‑in SQLite). If you're below that, install the latest LTS from <https://nodejs.org>.

## 2. Get the code and install dependencies

```
git clone https://github.com/MRsuperkosmos/tayugram-mcp
cd tayugram-mcp
npm install
```

## 3. Get your Telegram API keys

1. Open <https://my.telegram.org> and log in with your phone number.
2. Click **API development tools**.
3. Create an app (any title, e.g. "mcp"). You'll get an **api_id** (a number) and an **api_hash** (a long string). Keep them handy.

## 4. Log in

Run the interactive login and follow the prompts:

```
node src/login.js
```

It will ask for:
- your **api_id** and **api_hash** (only the first time),
- your **phone number** (international format, e.g. `+3161…`),
- the **login code** Telegram sends you (it appears in another logged‑in Telegram app, or by SMS),
- your **two‑step verification password**, if you have one.

Your login is saved to `~/.telegram-mcp/` (`config.json` + `session-<id>.txt`). **Keep these files private — they are full access to your account.** Don't share, upload, or commit them.

## 5. Connect it to Claude Code (or another MCP client)

```
claude mcp add --scope user telegram -- node C:\full\path\to\tayugram-mcp\src\server.js
```

Use the absolute path to `src/server.js`. Any MCP client works — just run `node src/server.js` (it speaks MCP over stdio).

## 6. Check it works

```
npm test
```

You should see **200 tools** and "ALL CHECKS PASSED". Then, once logged in:

```
node src/cli.js tg_status
```

should show `authorized: true`.

## What you can do next

- Browse every command in [`TOOLS.md`](TOOLS.md) (all 200, numbered, with descriptions).
- Add more accounts and switch between them with the `tg_use_account` tool.
- On Windows, use the AyuGram archive tools and the anti‑throttle / no‑sleep tools.

## Notes & cautions

- This automates a **real user account**. Automating a user account can violate the [Telegram Terms of Service](https://telegram.org/tos) — keep it low‑volume and personal. See the disclaimer in the [README](README.md).
- Importing an existing Telegram Desktop / AyuGram `tdata` folder is optional and advanced — see [`docs/tdata-import.md`](docs/tdata-import.md).

## Trouble?

| Symptom | Fix |
|---|---|
| Errors mentioning `node:sqlite` | Your Node is older than 22.5 — upgrade it. |
| "Not logged in" | Re‑run `node src/login.js`. |
| `FLOOD_WAIT` messages | Telegram rate limit — wait; the server slows itself down automatically. |
| `git`/`claude` not found | Install [Git](https://git-scm.com) / set up [Claude Code](https://claude.com/claude-code). |
