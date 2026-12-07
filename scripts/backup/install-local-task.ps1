[CmdletBinding()]
param([string]$ProjectRoot = '', [string]$TaskName = 'Nanami Website Backup')
$ErrorActionPreference = 'Stop'
if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$taskScript = Join-Path $ProjectRoot 'scripts\backup\local-backup.ps1'
if (-not (Test-Path -LiteralPath $taskScript -PathType Leaf)) { throw 'The backup script is missing.' }
$taskUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskPowerShell = Join-Path $PSHOME 'powershell.exe'
$taskAction = New-ScheduledTaskAction -Execute $taskPowerShell -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $taskScript + '"') -WorkingDirectory $ProjectRoot
$taskTrigger = New-ScheduledTaskTrigger -Daily -At '20:30'
$taskPrincipal = New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Limited
$taskSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden
$taskDefinition = New-ScheduledTask -Action $taskAction -Trigger $taskTrigger -Principal $taskPrincipal -Settings $taskSettings -Description 'Encrypted website inputs and latest server database/config backup. Restore verification on every run; retains 30 copies. Runs as the signed-in Windows user.'
Register-ScheduledTask -TaskName $TaskName -InputObject $taskDefinition -Force | Select-Object TaskName,State
