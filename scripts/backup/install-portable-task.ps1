param([string]$Python, [string]$Config)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not $Python) { $Python = (Get-Command python.exe).Source }
if (-not $Config) { $Config = Join-Path (Split-Path -Parent $project) 'Backups/backup-config.json' }
$runner = Join-Path $PSScriptRoot 'run-portable.ps1'
$hostExe = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden
foreach ($mode in @('backup','health')) {
    $suffix = if ($mode -eq 'backup') { '' } else { ' Health' }
    $arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $runner + '" -Mode ' + $mode + ' -Python "' + $Python + '" -Config "' + $Config + '"'
    $action = New-ScheduledTaskAction -Execute $hostExe -Argument $arguments -WorkingDirectory $project
    $time = if ($mode -eq 'backup') { '20:30' } else { '21:30' }
    $triggers = @(New-ScheduledTaskTrigger -Daily -At $time)
    if ($mode -eq 'health') { $triggers += New-ScheduledTaskTrigger -AtLogOn -User $user }
    $task = New-ScheduledTask -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Description 'Portable verified backups: daily 30, full 4; local health dashboard.'
    Register-ScheduledTask -TaskName ('Nanami Website Backup' + $suffix) -InputObject $task -Force | Select-Object TaskName,State
}
