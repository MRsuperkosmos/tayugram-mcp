// Keep AyuGram responsive while minimized, and stop the PC sleeping.
//
// Windows throttles minimized/background apps (EcoQoS "efficiency mode") and,
// combined with reduced timer resolution + occluded-window render throttling,
// AyuGram can slow to a crawl or stall its update loop while minimized. These
// tools disable power throttling for the AyuGram process (no admin needed),
// raise its priority, and keep a background supervisor re-applying it (Windows
// re-throttles on each minimize/restore). They also block system sleep so the
// PC stays awake for autonomous work without an autoclicker.
//
// Nothing here touches Telegram accounts; it's pure OS process/power control.
import { spawn, execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { S, obj } from "./tooldef.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.join(HERE, "..", "tools");

let sleepBlocker = null; // child process running keep-awake.ps1
let supervisor = null; // interval handle re-applying unthrottle
let supervisorInfo = { running: false, intervalSec: 0, lastApply: null, applied: 0 };

function ps(file, args) {
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(TOOLS, file), ...args], { windowsHide: true, timeout: 30000 }, (err, out, errOut) => {
      let parsed = null;
      try { parsed = JSON.parse(String(out).trim().split("\n").pop()); } catch {}
      resolve({ err: err ? String(err.message) : null, raw: String(out).trim(), stderr: String(errOut || "").trim(), json: parsed });
    });
  });
}

function findAyuPids() {
  return new Promise((resolve) => {
    execFile("tasklist", ["/FI", "IMAGENAME eq AyuGram.exe", "/FO", "CSV", "/NH"], { windowsHide: true }, (e, o) => {
      if (e) return resolve([]);
      resolve([...String(o).matchAll(/"AyuGram\.exe","(\d+)"/g)].map((m) => Number(m[1])));
    });
  });
}

export const methods = {};

export const powerApi = {
  async unthrottleAyu({ priority = "AboveNormal" } = {}) {
    const pids = await findAyuPids();
    if (!pids.length) return { ok: false, error: "AyuGram is not running" };
    const results = [];
    for (const pid of pids) {
      const r = await ps("unthrottle.ps1", ["-ProcessId", String(pid), "-Priority", priority]);
      results.push({ pid, applied: r.json?.ok ?? false, priority: r.json?.priority, controlMask: r.json?.afterControlMask, error: r.json ? undefined : r.err || r.stderr });
    }
    supervisorInfo.lastApply = new Date().toISOString();
    supervisorInfo.applied++;
    return { ok: results.some((x) => x.applied), pids, results };
  },

  async startSupervisor({ intervalSec = 45, priority = "AboveNormal" } = {}) {
    if (supervisor) clearInterval(supervisor);
    const tick = () => this.unthrottleAyu({ priority }).catch(() => {});
    await tick();
    supervisor = setInterval(tick, Math.max(15, intervalSec) * 1000);
    if (supervisor.unref) supervisor.unref();
    supervisorInfo = { running: true, intervalSec: Math.max(15, intervalSec), priority, lastApply: new Date().toISOString(), applied: supervisorInfo.applied };
    return { ok: true, ...supervisorInfo, note: "Re-applies anti-throttle to AyuGram on a timer (Windows re-throttles on minimize)." };
  },
  stopSupervisor() {
    if (supervisor) clearInterval(supervisor);
    supervisor = null;
    supervisorInfo.running = false;
    return { ok: true, stopped: true };
  },

  async preventSleep({ keepDisplay = false } = {}) {
    if (sleepBlocker && !sleepBlocker.killed) return { ok: true, already: true, pid: sleepBlocker.pid };
    const args = ["-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", path.join(TOOLS, "keep-awake.ps1")];
    if (keepDisplay) args.push("-Display");
    sleepBlocker = spawn("powershell.exe", args, { windowsHide: true, detached: true, stdio: "ignore" });
    sleepBlocker.unref();
    return { ok: true, pid: sleepBlocker.pid, keepDisplay, note: "System sleep is blocked while this MCP process runs." };
  },
  allowSleep() {
    if (sleepBlocker && !sleepBlocker.killed) { try { sleepBlocker.kill(); } catch {} }
    sleepBlocker = null;
    return { ok: true, stopped: true };
  },

  async powerStatus() {
    const pids = await findAyuPids();
    return {
      ayugramRunning: pids.length > 0,
      ayugramPids: pids,
      sleepBlocked: !!(sleepBlocker && !sleepBlocker.killed),
      supervisor: supervisorInfo,
    };
  },
};

const T = (name, description, inputSchema, run, mutating = false) => ({ name, description, inputSchema, run, mutating });

export const tools = () => [
  T("ayu_unthrottle", "Disable Windows power throttling (EcoQoS/efficiency mode) for AyuGram and raise its priority, so it stays responsive while minimized. No admin needed.", obj({ priority: S("string", { description: "Normal|AboveNormal|High (default AboveNormal)" }) }), (a) => powerApi.unthrottleAyu(a || {})),
  T("ayu_keep_responsive", "Start a background supervisor that re-applies the anti-throttle to AyuGram every intervalSec seconds (Windows re-throttles each time a window is minimized). Also the recommended fix for AyuGram lagging while minimized.", obj({ intervalSec: S("number", { description: "default 45" }), priority: S("string") }), (a) => powerApi.startSupervisor(a || {})),
  T("ayu_stop_supervisor", "Stop the anti-throttle supervisor.", obj({}), () => powerApi.stopSupervisor()),
  T("system_prevent_sleep", "Block the PC from sleeping while this MCP runs (keepDisplay:true also keeps the screen on). Lets you leave the machine working overnight without an autoclicker.", obj({ keepDisplay: S("boolean") }), (a) => powerApi.preventSleep(a || {})),
  T("system_allow_sleep", "Re-allow normal system sleep.", obj({}), () => powerApi.allowSleep()),
  T("system_power_status", "Whether sleep is blocked, AyuGram's pids, and the anti-throttle supervisor state.", obj({}), () => powerApi.powerStatus()),
];
