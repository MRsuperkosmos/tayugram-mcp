# Keeps Windows from sleeping while this script runs (no cursor, no key presses).
# Uses SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED [| ES_DISPLAY_REQUIRED]).
#   powershell -ExecutionPolicy Bypass -File keep-awake.ps1 [-Display]
param([switch]$Display)
$sig = '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
$k = Add-Type -MemberDefinition $sig -Name KeepAwake -Namespace Win32 -PassThru
$ES_CONTINUOUS = [uint32]0x80000000; $ES_SYSTEM_REQUIRED = [uint32]0x00000001; $ES_DISPLAY_REQUIRED = [uint32]0x00000002
$flags = $ES_CONTINUOUS -bor $ES_SYSTEM_REQUIRED
if ($Display) { $flags = $flags -bor $ES_DISPLAY_REQUIRED }
while ($true) { [void]$k::SetThreadExecutionState($flags); Start-Sleep -Seconds 50 }
