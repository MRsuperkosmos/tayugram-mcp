# Standalone overnight supervisor: keeps AyuGram from being throttled by Windows
# (EcoQoS/efficiency mode) while minimized. Runs detached, independent of the MCP
# session. Re-applies every 45s because Windows re-throttles a process each time
# its window is minimized. Sleep prevention is NOT here - that is the separate
# awake.ps1 toggle, so the PC can sleep when the user releases it.
#   powershell -ExecutionPolicy Bypass -WindowStyle Hidden -File ayu-supervisor.ps1
$ErrorActionPreference = "SilentlyContinue"
$thr = @"
using System;
using System.Runtime.InteropServices;
public static class PT {
  [StructLayout(LayoutKind.Sequential)]
  public struct STATE { public uint Version; public uint ControlMask; public uint StateMask; }
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool SetProcessInformation(IntPtr h, int cls, ref STATE s, int size);
}
"@
Add-Type -TypeDefinition $thr
while ($true) {
  foreach ($p in (Get-Process AyuGram -ErrorAction SilentlyContinue)) {
    try {
      $s = New-Object PT+STATE
      $s.Version = 1; $s.ControlMask = 5; $s.StateMask = 0   # throttling OFF (exec speed + timer)
      [void][PT]::SetProcessInformation($p.Handle, 4, [ref]$s, [Runtime.InteropServices.Marshal]::SizeOf($s))
      if ($p.PriorityClass -eq 'Normal' -or $p.PriorityClass -eq 'Idle' -or $p.PriorityClass -eq 'BelowNormal') { $p.PriorityClass = 'AboveNormal' }
    } catch {}
  }
  Start-Sleep -Seconds 45
}
