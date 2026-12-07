[CmdletBinding()]
param(
    [ValidateSet('Backup','Verify','RestoreTest','Extract')][string]$Mode = 'Backup',
    [string]$ProjectRoot = '',
    [string]$BackupRoot = '',
    [string]$Archive = '',
    [string]$SshHost = 'hw',
    [switch]$SkipServer
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
Add-Type -AssemblyName System.IO.Compression
$taskEntropy = [Text.Encoding]::UTF8.GetBytes('Nanami website backup v1')

function Get-Digest([byte[]]$Bytes) {
    $taskHasher = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($taskHasher.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant() }
    finally { $taskHasher.Dispose() }
}
function Assert-PlainPath([string]$File) {
    $taskCurrent = [IO.Path]::GetFullPath($File)
    while ($taskCurrent) {
        if (Test-Path -LiteralPath $taskCurrent) {
            if ((Get-Item -LiteralPath $taskCurrent -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Backup paths must not contain reparse points.' }
        }
        $taskCurrent = [IO.Path]::GetDirectoryName($taskCurrent)
    }
}
function Set-PrivateDirectory([string]$Directory) {
    Assert-PlainPath $Directory
    if (-not (Test-Path -LiteralPath $Directory)) { New-Item -ItemType Directory -Path $Directory | Out-Null }
    $taskSid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $taskAcl = [Security.AccessControl.DirectorySecurity]::new()
    $taskAcl.SetOwner($taskSid)
    $taskAcl.SetAccessRuleProtection($true,$false)
    foreach ($taskPrincipal in @($taskSid,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'))) {
        $taskRule = [Security.AccessControl.FileSystemAccessRule]::new($taskPrincipal,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
        $taskAcl.AddAccessRule($taskRule)
    }
    [IO.Directory]::SetAccessControl($Directory,$taskAcl)
}
function Assert-EntryName([string]$Name) {
    if (-not $Name -or [IO.Path]::IsPathRooted($Name) -or $Name.Contains('\') -or $Name.Contains(':')) { throw 'Unsafe backup path.' }
    foreach ($taskPart in $Name.Split('/')) {
        if (-not $taskPart -or $taskPart -in @('.','..') -or $taskPart.TrimEnd(' ','.') -ne $taskPart -or $taskPart.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or $taskPart -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)') { throw 'Unsafe backup path segment.' }
    }
}
function Remove-PrivateTemporary([string]$Directory,[string]$Parent) {
    Assert-PlainPath $Directory
    $taskAbsolute = (Resolve-Path -LiteralPath $Directory).Path
    if ((Split-Path -Parent $taskAbsolute) -ne [IO.Path]::GetFullPath($Parent) -or (Split-Path -Leaf $taskAbsolute) -notmatch '^\.(pending|restore)-[0-9a-f]{32}$') { throw 'Refusing unsafe temporary cleanup.' }
    Remove-Item -LiteralPath $taskAbsolute -Recurse -Force
}
function Read-ZipEntry($Entry) {
    $taskInput = $Entry.Open()
    $taskBuffer = [IO.MemoryStream]::new()
    try { $taskInput.CopyTo($taskBuffer); return ,$taskBuffer.ToArray() }
    finally { $taskInput.Dispose(); $taskBuffer.Dispose() }
}
function Test-Bundle([string]$File,[string]$RestoreInto = '') {
    $taskProtected = [IO.File]::ReadAllBytes($File)
    $taskPlain = [Security.Cryptography.ProtectedData]::Unprotect($taskProtected,$taskEntropy,'CurrentUser')
    $taskMemory = [IO.MemoryStream]::new($taskPlain,$false)
    $taskZip = [IO.Compression.ZipArchive]::new($taskMemory,[IO.Compression.ZipArchiveMode]::Read)
    try {
        $taskNames = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($taskEntry in $taskZip.Entries) {
            Assert-EntryName $taskEntry.FullName
            if (-not $taskNames.Add($taskEntry.FullName)) { throw 'Duplicate archive path.' }
        }
        $taskManifestEntry = $taskZip.GetEntry('MANIFEST.json')
        if (-not $taskManifestEntry) { throw 'Backup manifest is missing.' }
        $taskManifest = [Text.Encoding]::UTF8.GetString((Read-ZipEntry $taskManifestEntry)) | ConvertFrom-Json
        if ($taskManifest.format -ne 1 -or $taskZip.Entries.Count -ne @($taskManifest.files).Count + 1) { throw 'Unexpected backup format or file count.' }
        $taskSeen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($taskRecord in $taskManifest.files) {
            Assert-EntryName $taskRecord.path
            if (-not $taskSeen.Add($taskRecord.path) -or $taskRecord.path -eq 'MANIFEST.json' -or $taskRecord.sha256 -notmatch '^[0-9a-f]{64}$' -or $taskRecord.bytes -lt 0) { throw 'Invalid backup record.' }
            $taskEntry = $taskZip.GetEntry($taskRecord.path)
            if (-not $taskEntry) { throw 'Backup entry is missing.' }
            [byte[]]$taskBytes = Read-ZipEntry $taskEntry
            if ($taskBytes.LongLength -ne $taskRecord.bytes -or (Get-Digest $taskBytes) -ne $taskRecord.sha256) { throw 'Backup checksum mismatch.' }
            if ($RestoreInto) {
                $taskTarget = [IO.Path]::GetFullPath((Join-Path $RestoreInto $taskRecord.path))
                if (-not $taskTarget.StartsWith($RestoreInto + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Restore escaped the isolated directory.' }
                $taskParent = Split-Path -Parent $taskTarget
                if (-not (Test-Path -LiteralPath $taskParent)) { New-Item -ItemType Directory -Path $taskParent | Out-Null }
                [IO.File]::WriteAllBytes($taskTarget,$taskBytes)
                if ((Get-FileHash -LiteralPath $taskTarget -Algorithm SHA256).Hash.ToLowerInvariant() -ne $taskRecord.sha256) { throw 'Restored file checksum mismatch.' }
            }
        }
        if ($RestoreInto) { [IO.File]::WriteAllBytes((Join-Path $RestoreInto 'MANIFEST.json'),(Read-ZipEntry $taskManifestEntry)) }
        $taskPrivate = @($taskManifest.files | Where-Object { $_.path.StartsWith('local/private-gallery/') })
        return [pscustomobject]@{ok=$true;files=@($taskManifest.files).Count;privateInputs=$taskPrivate.Count;serverIncluded=$taskManifest.serverIncluded;createdAt=$taskManifest.createdAt;restoreTest=[bool]$RestoreInto}
    }
    finally { $taskZip.Dispose(); $taskMemory.Dispose(); [Array]::Clear($taskPlain,0,$taskPlain.Length) }
}
function Invoke-RestoreTest([string]$File,[string]$Parent,[switch]$KeepFiles) {
    Assert-PlainPath $Parent
    if (-not (Test-Path -LiteralPath $Parent -PathType Container)) { throw 'The isolated restore workspace does not exist.' }
    $taskRestore = Join-Path $Parent ('.restore-' + [Guid]::NewGuid().ToString('N'))
    Set-PrivateDirectory $taskRestore
    try {
        $taskReport = Test-Bundle $File $taskRestore
        if ($KeepFiles) {
            $taskReport | Add-Member -NotePropertyName recoveryDirectory -NotePropertyValue $taskRestore
            $taskRestore = $null
        }
        return $taskReport
    }
    finally { if ($taskRestore) { Remove-PrivateTemporary $taskRestore $Parent } }
}
function Get-InputFiles([string]$Directory) {
    Assert-PlainPath $Directory
    foreach ($taskChild in (Get-ChildItem -LiteralPath $Directory -Force)) {
        if ($taskChild.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Backup inputs must not contain links.' }
        if ($taskChild.PSIsContainer) { Get-InputFiles $taskChild.FullName } else { $taskChild }
    }
}

if ($Mode -ne 'Backup') {
    if (-not $Archive) { throw '-Archive is required.' }
    $Archive = [IO.Path]::GetFullPath($Archive)
    if ($Mode -eq 'Verify') { Test-Bundle $Archive | ConvertTo-Json -Compress }
    else {
        if (-not $BackupRoot) { $BackupRoot = Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))) 'Backups\Automatic' }
        Invoke-RestoreTest $Archive ([IO.Path]::GetFullPath($BackupRoot).TrimEnd('\')) -KeepFiles:($Mode -eq 'Extract') | ConvertTo-Json -Compress
    }
    exit 0
}
if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot) }
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path.TrimEnd('\')
Assert-PlainPath $ProjectRoot
if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot 'package.json'))) { throw 'Project root is not the website repository.' }
if (-not $BackupRoot) { $BackupRoot = Join-Path (Split-Path -Parent $ProjectRoot) 'Backups\Automatic' }
$BackupRoot = [IO.Path]::GetFullPath($BackupRoot).TrimEnd('\')
if ($BackupRoot -eq $ProjectRoot -or $BackupRoot.StartsWith($ProjectRoot + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'Store backups outside the repository.' }
Set-PrivateDirectory $BackupRoot
$taskLock = $null
$taskTemporary = $null
$taskMemory = $null
$taskZip = $null
$taskPlain = $null
try {
    $taskLock = [IO.File]::Open((Join-Path $BackupRoot '.backup.lock'),'OpenOrCreate','ReadWrite','None')
    $taskTemporary = Join-Path $BackupRoot ('.pending-' + [Guid]::NewGuid().ToString('N'))
    Set-PrivateDirectory $taskTemporary
    $taskMemory = [IO.MemoryStream]::new()
    $taskZip = [IO.Compression.ZipArchive]::new($taskMemory,[IO.Compression.ZipArchiveMode]::Create,$true)
    $taskRecords = [Collections.Generic.List[object]]::new()
    function Add-BackupBytes([string]$Name,[byte[]]$Bytes) {
        Assert-EntryName $Name
        $taskEntry = $taskZip.CreateEntry($Name,[IO.Compression.CompressionLevel]::Optimal)
        $taskOutput = $taskEntry.Open()
        try { $taskOutput.Write($Bytes,0,$Bytes.Length) } finally { $taskOutput.Dispose() }
        $taskRecords.Add([pscustomobject]@{path=$Name;bytes=$Bytes.LongLength;sha256=(Get-Digest $Bytes)})
    }
    $taskEnvironment = Join-Path $ProjectRoot '.env.local'
    Assert-PlainPath $taskEnvironment
    if (-not (Test-Path -LiteralPath $taskEnvironment -PathType Leaf)) { throw 'Local gallery configuration is missing.' }
    $taskInputs = @(Get-Item -LiteralPath $taskEnvironment -Force)
    foreach ($taskFolder in @('src\config','private-gallery')) {
        $taskPath = Join-Path $ProjectRoot $taskFolder
        if (-not (Test-Path -LiteralPath $taskPath -PathType Container)) { throw ('Missing input directory: ' + $taskFolder) }
        $taskInputs += @(Get-InputFiles $taskPath)
    }
    foreach ($taskFile in $taskInputs) {
        $taskRelative = $taskFile.FullName.Substring($ProjectRoot.Length + 1).Replace('\','/')
        Add-BackupBytes ('local/' + $taskRelative) ([IO.File]::ReadAllBytes($taskFile.FullName))
    }
    $taskServerIncluded = $false
    $taskServerError = $false
    if (-not $SkipServer) {
        try {
            $taskRemote = @(& ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=10 -o ServerAliveCountMax=2 $SshHost /usr/local/sbin/nanami-backup latest-small 2>$null)
            if ($LASTEXITCODE -ne 0 -or $taskRemote.Count -ne 1 -or $taskRemote[0] -notmatch '^/var/backups/nanami/daily-\d{8}T\d{12}Z/snapshot\.tar\.gz$') { throw 'No valid server backup was returned.' }
            $taskStampText = [regex]::Match($taskRemote[0],'daily-(\d{8}T\d{12}Z)').Groups[1].Value
            $taskServerTime = [DateTime]::ParseExact($taskStampText,'yyyyMMddTHHmmssffffffZ',[Globalization.CultureInfo]::InvariantCulture,([Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal))
            $taskAge = ([DateTime]::UtcNow - $taskServerTime).TotalHours
            if ($taskAge -gt 48 -or $taskAge -lt -0.25) { throw 'Server backup timestamp is not current.' }
            $taskDownload = Join-Path $taskTemporary 'server-snapshot.tar.gz'
            $taskChecksums = Join-Path $taskTemporary 'SHA256SUMS'
            foreach ($taskTransfer in @(@($taskRemote[0],$taskDownload),@(($taskRemote[0] -replace 'snapshot.tar.gz$','SHA256SUMS'),$taskChecksums))) {
                & scp -q -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=10 -o ServerAliveCountMax=2 ($SshHost + ':' + $taskTransfer[0]) $taskTransfer[1]
                if ($LASTEXITCODE -ne 0) { throw 'Server backup download failed.' }
            }
            $taskExpected = ([IO.File]::ReadAllText($taskChecksums)).Trim()
            if ($taskExpected -notmatch '^([0-9a-f]{64})  snapshot\.tar\.gz$') { throw 'Invalid server checksum.' }
            if ((Get-FileHash -LiteralPath $taskDownload -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Matches[1]) { throw 'Server backup checksum mismatch.' }
            Add-BackupBytes 'server/snapshot.tar.gz' ([IO.File]::ReadAllBytes($taskDownload))
            $taskServerIncluded = $true
        } catch {
            $taskServerError = $true
            Write-Warning 'The server copy could not be refreshed. Local inputs will still be backed up.'
        }
    }
    $taskCommit = (& git -C $ProjectRoot rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Could not record the repository revision.' }
    $taskManifest = @{format=1;createdAt=[DateTime]::UtcNow.ToString('o');project=$ProjectRoot;gitCommit=$taskCommit;serverIncluded=$taskServerIncluded;files=$taskRecords.ToArray()}
    $taskManifestEntry = $taskZip.CreateEntry('MANIFEST.json')
    $taskManifestOutput = $taskManifestEntry.Open()
    try {
        [byte[]]$taskManifestBytes = [Text.Encoding]::UTF8.GetBytes(($taskManifest | ConvertTo-Json -Depth 6))
        $taskManifestOutput.Write($taskManifestBytes,0,$taskManifestBytes.Length)
    } finally { $taskManifestOutput.Dispose() }
    $taskZip.Dispose(); $taskZip = $null
    $taskPlain = $taskMemory.ToArray()
    $taskProtected = [Security.Cryptography.ProtectedData]::Protect($taskPlain,$taskEntropy,'CurrentUser')
    $taskPendingFile = Join-Path $taskTemporary 'backup.dpapi'
    [IO.File]::WriteAllBytes($taskPendingFile,$taskProtected)
    $taskReport = Invoke-RestoreTest $taskPendingFile $BackupRoot
    $taskDestination = Join-Path $BackupRoot ('nanami-' + [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssffffffZ') + '.dpapi')
    Move-Item -LiteralPath $taskPendingFile -Destination $taskDestination
    $taskReport | Add-Member -NotePropertyName archive -NotePropertyValue $taskDestination
    $taskReport | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $BackupRoot 'last-run.json') -Encoding utf8
    $taskOld = @(Get-ChildItem -LiteralPath $BackupRoot -File | Where-Object { $_.Name -match '^nanami-\d{8}T\d{12}Z\.dpapi$' } | Sort-Object Name -Descending | Select-Object -Skip 30)
    foreach ($taskFile in $taskOld) { Assert-PlainPath $taskFile.FullName; Remove-Item -LiteralPath $taskFile.FullName }
    $taskReport | ConvertTo-Json -Compress
    if ($taskServerError) { exit 1 }
} finally {
    if ($taskZip) { $taskZip.Dispose() }
    if ($taskMemory) { $taskMemory.Dispose() }
    if ($taskPlain) { [Array]::Clear($taskPlain,0,$taskPlain.Length) }
    if ($taskTemporary -and (Test-Path -LiteralPath $taskTemporary)) { Remove-PrivateTemporary $taskTemporary $BackupRoot }
    if ($taskLock) { $taskLock.Dispose() }
}
