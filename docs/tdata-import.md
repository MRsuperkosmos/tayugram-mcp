# Importing an existing `tdata` folder (optional, advanced)

The normal way to log in is `node src/login.js` (phone + code). You only need this
document if you want to import accounts from an existing **Telegram Desktop** or
**AyuGram** `tdata/` folder instead of logging in by phone.

## Requirements

Python 3.12 with:

```bash
py -3.12 -m pip install opentele telethon
```

## Usage

```bash
# list accounts in a tdata folder
py -3.12 tools/session-from-tdata.py "<path to tdata>" list out.txt

# create an INDEPENDENT session for one account (no 2FA prompt for non-2FA accounts)
py -3.12 tools/session-from-tdata.py "<path to tdata>" <userId> telethon.txt qr "<2fa password if any>"

# then convert the Telethon session to this MCP's GramJS session + register it
node tools/convert-session.mjs telethon.txt <userId> qr "<label>" '<deviceJson or @file>' <apiId> <apiHash>
```

- **`qr` mode** creates a brand‑new, independent authorization for the account
  (recommended). **`shared` mode** reuses the desktop client's own auth key; do
  **not** run a `shared` session at the same time as the desktop client for that
  account — two clients on one authorization interfere with each other.
- Delete the intermediate `telethon.txt` after conversion.

## Known issue: "Unknown key type in encrypted map"

`opentele` (as of writing) fails to read `tdata` produced by **Telegram Desktop 5.x
/ AyuGram 7.x** because its map reader doesn't know the newer `lskType` keys. If you
hit `TDataReadMapDataFailed: Unknown key type in encrypted map: <N>`, add handling
for the new keys (`0x17`–`0x1e`) to `opentele/td/account.py` in the
`MapData.read` loop, before the final `else` that raises:

```python
elif keyType == 0x17:  # lskCustomEmojiKeys
    map.stream.readUInt64(); map.stream.readUInt64(); map.stream.readUInt64()
elif keyType == 0x18:  # lskSearchSuggestions
    map.stream.readUInt64()
elif keyType == 0x19:  # lskWebviewTokens
    _a, _b = QByteArray(), QByteArray()
    map.stream >> _a >> _b
elif keyType in (0x1a, 0x1b, 0x1c, 0x1e):  # RoundPlaceholder / InlineBotsDownloads / MediaLastPlaybackPositions / Prefs
    map.stream.readUInt64()
elif keyType == 0x1d:  # lskBotStorages
    count = map.stream.readUInt32()
    for _ in range(count):
        map.stream.readUInt64(); map.stream.readUInt64()
```

This is an upstream `opentele` limitation, not a bug in this project.
