# Multi Checker retrospective study; no Locutus runtime/API or DB writes.
# Default is metadata only; -Analyze reads offline snapshot under read-only guards.
# -AnalyzeCurrentUid explicitly allows short indexed read-only cache statements; stops on contention or budget.
param([switch]$Analyze, [switch]$InspectSources, [switch]$AnalyzeCurrentUid, [switch]$NetworkCohort, [switch]$CurrentBans, [switch]$TransitionReference, [switch]$ReportCohort, [switch]$SnapshotCohort, [switch]$SnapshotUidAssociation)
$ErrorActionPreference = 'Stop'
if ($SnapshotUidAssociation -and -not $SnapshotCohort) { throw 'UID association requires explicit snapshot cohort.' }
if ($SnapshotCohort -and ($AnalyzeCurrentUid -or $InspectSources)) { throw 'Snapshot cohort is strictly offline.' }
if ($ReportCohort -and -not ($AnalyzeCurrentUid -and $NetworkCohort -and $CurrentBans)) { throw 'Report cohort requires explicit current UID, network cohort and current bans.' }
if ($CurrentBans -and -not ($AnalyzeCurrentUid -and ($NetworkCohort -or $TransitionReference))) { throw 'Current bans require explicit current UID cohort/reference.' }
if ($TransitionReference -and (-not $AnalyzeCurrentUid -or $NetworkCohort)) { throw 'Transition reference requires -AnalyzeCurrentUid and is distinct from -NetworkCohort.' }
if ($NetworkCohort -and -not $AnalyzeCurrentUid) { throw 'Network cohort requires explicit -AnalyzeCurrentUid.' }
$root = 'E:\locutus3\database'
$files = @('nations.db','locutus.db')
if (-not (Test-Path -LiteralPath $root -PathType Container)) { throw 'Old snapshot directory unavailable; no live fallback.' }
# Reject reparse points in the entire path, including links to live DBs.
$dir = Get-Item -LiteralPath $root
while ($null -ne $dir) {
    if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Snapshot path contains a reparse point.' }
    $dir = $dir.Parent
}
$metadata = foreach ($file in $files) {
    $p = Join-Path $root $file
    $f = Get-Item -LiteralPath $p
    if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Snapshot file is a reparse point.' }
    $sidecars = @('-wal','-shm','-journal') | ForEach-Object { if(Test-Path -LiteralPath ($p+$_)) { Get-Item -LiteralPath ($p+$_) | Select-Object Name,Length,LastWriteTimeUtc } }
    [pscustomobject]@{Name=$f.Name;Bytes=$f.Length;ModifiedUtc=$f.LastWriteTimeUtc;Sidecars=@($sidecars)}
}
$metadata | ConvertTo-Json -Depth 4 -Compress
if ($InspectSources) {
    # Metadata only: no opening any live SQLite connection. For the current
    # cache, the first 100 bytes identify the SQLite file format/locking mode.
    Get-ChildItem -LiteralPath $root -File | Where-Object { $_.Name -match '(?i)locutus|discord|nation|uid|backup' } | Select-Object Name,Length,LastWriteTimeUtc | ConvertTo-Json -Compress
    $current = 'H:\Github\locutus\database\locutus.db'
    if (Test-Path -LiteralPath $current) {
        $f = Get-Item -LiteralPath $current
        $h = [IO.File]::Open($current,[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
        try {
            $header = New-Object byte[] 100
            $got = $h.Read($header,0,$header.Length)
            if ($got -ne 100) { throw 'Current database header too short.' }
            [pscustomobject]@{
                Name=$f.Name;Bytes=$f.Length;ModifiedUtc=$f.LastWriteTimeUtc;
                SQLite=([Text.Encoding]::ASCII.GetString($header,0,15) -eq 'SQLite format 3');
                WriteVersion=$header[18];ReadVersion=$header[19];
                Sidecars=@( @('-wal','-shm','-journal') | ForEach-Object { if(Test-Path -LiteralPath ($current+$_)) {Get-Item -LiteralPath ($current+$_) | Select-Object Name,Length,LastWriteTimeUtc} } )
            } | ConvertTo-Json -Depth 4 -Compress
        } finally { $h.Dispose() }
    }
    Get-ChildItem -LiteralPath 'H:\Github\locutus\database' -File | Where-Object { $_.Name -match '(?i)locutus|discord|uid|backup' } | Select-Object Name,Length,LastWriteTimeUtc | ConvertTo-Json -Compress
    return
}
$python = Get-Command python.exe -ErrorAction SilentlyContinue
if (-not $python) { $python = Get-Command py.exe -ErrorAction SilentlyContinue }
if (-not $python) { throw 'Python unavailable; cannot perform read-only SQLite analysis.' }
if (-not ($Analyze -or $AnalyzeCurrentUid -or $SnapshotCohort)) { return }
# No journal/WAL/SHM at all: do not recover, checkpoint or guess at completeness.
foreach($m in $metadata) { if($m.Sidecars.Count -ne 0){throw 'Snapshot sidecar exists; refusing read.'} }
$handles = @()
$temp = $null
try {
    # Read sharing only: fails if any existing writer holds a handle; prevents
    # any writes/deletion for the duration. Acquire both before querying either.
    foreach ($file in $files) {
        $p = Join-Path $root $file
        $handles += [IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
        foreach($suffix in @('-wal','-shm','-journal')) {
            if(Test-Path -LiteralPath ($p+$suffix)) { throw 'Sidecar appeared; refusing read.' }
        }
    }
    $temp = Join-Path ([IO.Path]::GetTempPath()) ('multi-offline-'+[guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $temp | Out-Null
    # Source only, no raw database copied; Python temporary files confined to temp.
    $env:TMP = $temp
    $env:TEMP = $temp
    $env:PYTHONDONTWRITEBYTECODE = '1'
    if ($SnapshotCohort) {
        $archive = 'H:\Github\locutus\data\nations'
        $dir = Get-Item -LiteralPath $archive
        while ($null -ne $dir) {
            if ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Archive path contains a reparse point.' }
            $dir = $dir.Parent
        }
        $snapshotArgs = @('--weekly')
        if ($SnapshotUidAssociation) { $snapshotArgs += @('--current-uid','H:\Github\locutus\database\locutus.db') }
        & $python.Source -B (Join-Path $PSScriptRoot '..\lab\multiSnapshotStudy.py') $root $archive @snapshotArgs
    } elseif ($AnalyzeCurrentUid) {
        # The Python module uses ordinary SQLite read-only locking, short
        # bounded statements, no retry, and no immutable or backup on live data.
        $studyArgs = @()
        if ($NetworkCohort) { $studyArgs += '--network-cohort' }
        if ($CurrentBans) { $studyArgs += '--current-bans' }
        if ($TransitionReference) { $studyArgs += '--transition-reference' }
        if ($ReportCohort) { $studyArgs += '--report-cohort' }
        & $python.Source -B (Join-Path $PSScriptRoot '..\lab\multiCalibration.py') $root --current-uid 'H:\Github\locutus\database\locutus.db' @studyArgs
    } else {
        & $python.Source -B (Join-Path $PSScriptRoot '..\lab\multiCalibration.py') $root
    }
    if ($LASTEXITCODE -ne 0) { throw 'Offline analysis failed.' }
    $anon = Join-Path $temp 'multi-activity-anonymous.json'
    if (Test-Path -LiteralPath $anon) {
        & node.exe (Join-Path $PSScriptRoot '..\lab\multiCalibrationActivity.cjs') $anon
        if ($LASTEXITCODE -ne 0) { throw 'Exact frontend activity evaluation failed.' }
    }
} finally {
    foreach ($h in $handles) { $h.Dispose() }
    if($temp -and (Test-Path -LiteralPath $temp)) {
        Remove-Item -LiteralPath $temp -Recurse -Force
        Write-Output ('Cleaned temporary directory: '+$temp)
    }
}
