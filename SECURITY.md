# Security Policy

## Handling of credentials

This tool stores a full MTProto login session for your account under
`%USERPROFILE%\.telegram-mcp\` (`session-<id>.txt`) together with `config.json`
(your `api_id`/`api_hash`). **Anyone with those files can control your Telegram
account.** They are git‑ignored; never share, upload, or commit them. To revoke
access, delete the session file and terminate the session from another Telegram
client (Settings → Devices).

## Scope & intent

The server exposes no destructive account operations and restricts `tg_raw` to
read‑only query methods. It is intended for personal use of your own account.

## Reporting a vulnerability

If you find a security issue in this code, please open a **private** report via
GitHub Security Advisories on the repository, or open an issue that describes the
class of problem without a working exploit. Do not include real credentials or
other people's data in reports.
