[CmdletBinding()]
param([string]$Mode, [string]$Python, [string]$Config)
$ErrorActionPreference = 'Stop'
& $Python (Join-Path $PSScriptRoot 'workstation.py') $Mode --config $Config
exit $LASTEXITCODE
