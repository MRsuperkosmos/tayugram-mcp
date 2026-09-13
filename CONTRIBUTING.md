# Contributing

Thanks for your interest in improving telegram-ayugram-mcp.

## Ground rules

- **Never commit secrets.** `config.json`, `session-*.txt`, `.token`, and anything
  under `.telegram-mcp/` are per‑user credentials and are git‑ignored. Do not add
  real phone numbers, account ids, usernames, or chat ids to code or tests.
- Keep the **safety model** intact: no tools that delete the account, delete/leave
  groups or channels, delete other people's messages, grant admin rights, ban
  members, or terminate sessions. `tg_raw` stays read‑only.
- Match the existing style: each domain lives in its own `src/tg-*.js` / `src/ayu-*.js`
  module that exports `methods` (mixed into `TgClient`) and `tools(tg, ayu)`.

## Dev setup

```bash
npm install
npm test            # offline self-test (queue, registry, AyuGram DB, MCP boot)
```

For live testing you need a logged‑in account. The `test-*.mjs` scripts write only
to Saved Messages with a `[MCP-TEST]` marker and clean up afterward; configure
targets via env vars (`TG_TEST_USER`, `TG_TEST_CHANNEL`, `TG_TEST_IMG`, …).

## Pull requests

- Add or update the offline self‑test when you add tools.
- Update `README.md` and `CHANGELOG.md`.
- Explain the threat model / safety impact of any new write tool.

By contributing you agree your contributions are licensed under Apache‑2.0.
