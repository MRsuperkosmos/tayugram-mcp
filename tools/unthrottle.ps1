# Disables Windows power throttling (EcoQoS / "efficiency mode") for a process
# and optionally raises its priority. Works for processes of the current user
# without admin rights. Windows throttles background/minimized apps on laptops;
# this keeps AyuGram responsive while minimized.
#   powershell -ExecutionPolicy Bypass -File unthrottle.ps1 -ProcessId 1234 [-Priority AboveNormal] [-Restore]
param([int]$ProcessId, [string]$Priority = "", [switch]$Restore)
$src = @"
using System;
using System.Runtime.InteropServices;
public static class PT {
  [StructLayout(LayoutKind.Sequential)]
  public struct PROCESS_POWER_THROTTLING_STATE { public uint Version; public uint ControlMask; public uint StateMask; }
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool SetProcessInformation(IntPtr h, int cls, ref PROCESS_POWER_THROTTLING_STATE s, int size);
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool GetProcessInformation(IntPtr h, int cls, ref PROCESS_POWER_THROTTLING_STATE s, int size);
  public const int ProcessPowerThrottling = 4;
  public const uint PROCESS_POWER_THROTTLING_EXECUTION_SPEED = 0x1;
  public const uint PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION = 0x4;
}
"@
Add-Type -TypeDefinition $src -ErrorAction Stop
$p = Get-Process -Id $ProcessId -ErrorAction Stop
$h = $p.Handle
$s = New-Object PT+PROCESS_POWER_THROTTLING_STATE
$s.Version = 1
$size = [Runtime.InteropServices.Marshal]::SizeOf($s)
$before = New-Object PT+PROCESS_POWER_THROTTLING_STATE
$before.Version = 1
[void][PT]::GetProcessInformation($h, [PT]::ProcessPowerThrottling, [ref]$before, $size)
if ($Restore) {
  $s.ControlMask = 0; $s.StateMask = 0   # back to system-managed
} else {
  $s.ControlMask = [PT]::PROCESS_POWER_THROTTLING_EXECUTION_SPEED -bor [PT]::PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION
  $s.StateMask = 0                        # mask set + state 0 = throttling DISABLED
}
$ok = [PT]::SetProcessInformation($h, [PT]::ProcessPowerThrottling, [ref]$s, $size)
$err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
$prio = $null
if ($Priority -and -not $Restore) { try { $p.PriorityClass = $Priority; $prio = $p.PriorityClass.ToString() } catch { $prio = "error: " + $_.Exception.Message } }
$after = New-Object PT+PROCESS_POWER_THROTTLING_STATE
$after.Version = 1
[void][PT]::GetProcessInformation($h, [PT]::ProcessPowerThrottling, [ref]$after, $size)
@{ ok = $ok; win32Error = $err; pid = $ProcessId; name = $p.ProcessName; beforeControlMask = $before.ControlMask; beforeStateMask = $before.StateMask; afterControlMask = $after.ControlMask; afterStateMask = $after.StateMask; priority = $p.PriorityClass.ToString(); prioritySet = $prio; restored = [bool]$Restore } | ConvertTo-Json -Compress
