# Creates a NEW Telegram session for this MCP by asking the existing AyuGram
# (tdesktop-format tdata) session to authorize a QR login. Requires Python 3.12
# with `opentele` (its map reader is patched for tdesktop 5.x keys, see REPORT).
# Loads the account manually because opentele's TDesktop loader recurses on
# multi-account tdata. The Telethon string session is written to a file
# (never printed); tools/convert-session.mjs turns it into the GramJS session.
#
#   py -3.12 tools/session-from-tdata.py <tdata dir> <list|user id|index> <out file> [2fa password]
import asyncio, sys, json, traceback
from opentele import td
from opentele.tl import TelegramClient
from opentele.api import API, CreateNewSession
from opentele.td.configs import QByteArray
from telethon.sessions import StringSession

tdata, which, out = sys.argv[1], sys.argv[2], sys.argv[3]
mode = sys.argv[4] if len(sys.argv) > 4 else "qr"          # qr = new independent session; shared = reuse AyuGram's auth key
password = sys.argv[5] if len(sys.argv) > 5 else None
from opentele.api import UseCurrentSession


def load_accounts():
    keyData = td.Storage.ReadFile("key_data", tdata)
    salt, keyEncrypted, infoEncrypted = QByteArray(), QByteArray(), QByteArray()
    keyData.stream >> salt >> keyEncrypted >> infoEncrypted
    passcodeKey = td.Storage.CreateLocalKey(salt, QByteArray(b""))
    keyInnerData = td.Storage.DecryptLocal(keyEncrypted, passcodeKey)
    localKey = td.AuthKey(keyInnerData.stream.readRawData(256))
    info = td.Storage.DecryptLocal(infoEncrypted, localKey)
    count = info.stream.readInt32()

    class Owner:
        api = API.TelegramDesktop
        kPerformanceMode = False

    accounts = []
    for _ in range(count):
        index = info.stream.readInt32()
        acc = td.Account(Owner(), basePath=tdata, api=API.TelegramDesktop, keyFile="data", index=index)
        acc.prepareToStart(localKey)
        if acc.isLoaded():
            accounts.append((index, acc))
    return accounts


async def main():
    accounts = load_accounts()
    listing = [{"index": i, "userId": a.UserId, "dc": int(a.MainDcId)} for i, a in accounts]
    if which == "list":
        print(json.dumps({"ok": True, "accounts": listing}))
        return
    acc = None
    for i, a in accounts:
        if str(i) == which or str(a.UserId) == which:
            acc = a
    if acc is None:
        print(json.dumps({"ok": False, "error": "account not found", "accounts": listing}))
        return
    if mode == "shared":
        api = API.TelegramDesktop
        client = await TelegramClient.FromTDesktop(acc, session=None, flag=UseCurrentSession, api=api)
        with open(out, "w", encoding="utf-8") as f:
            f.write(StringSession.save(client.session))
        print(json.dumps({"ok": True, "mode": "shared", "userId": acc.UserId, "dc": int(acc.MainDcId), "api": {"api_id": api.api_id, "api_hash": api.api_hash}, "savedTo": out}))
        return
    api = API.TelegramDesktop.Generate(system="windows", unique_id="telegram-mcp-" + str(acc.UserId))
    client = await TelegramClient.FromTDesktop(acc, session=None, flag=CreateNewSession, api=api, password=password)
    await client.connect()
    me = await client.get_me()
    with open(out, "w", encoding="utf-8") as f:
        f.write(StringSession.save(client.session))
    print(json.dumps({"ok": True, "mode": "qr", "userId": me.id, "username": me.username, "firstName": me.first_name,
                      "api": {"api_id": api.api_id, "api_hash": api.api_hash, "device_model": api.device_model, "system_version": api.system_version,
                              "app_version": api.app_version, "lang_code": api.lang_code, "system_lang_code": api.system_lang_code, "lang_pack": api.lang_pack},
                      "savedTo": out}))
    await client.disconnect()

try:
    asyncio.run(main())
except Exception as e:
    print(json.dumps({"ok": False, "error": type(e).__name__ + ": " + str(e)}))
