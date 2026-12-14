param([string]$ProjectRoot='C:\xampp\htdocs\m2u-topup',[switch]$Apply)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath($ProjectRoot)
if(!(Test-Path -LiteralPath (Join-Path $root 'backend\prisma\schema.prisma'))){throw 'M2U project not found'}
$entries=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'manifest.json') -Raw|ConvertFrom-Json
$pending=@()
foreach($entry in $entries){
    if($entry.path -notmatch '^(scripts/release-qa/[A-Za-z0-9._-]+|RELEASE_QA_GUIDE\.md|MIGRATION_AND_ROLLBACK_PLAN\.md)$'){throw 'Unsafe manifest path'}
    $src=Join-Path (Join-Path $PSScriptRoot 'files') $entry.path
    $dst=Join-Path $root $entry.path
    if((Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash -ne $entry.sha256){throw "Bundle hash mismatch: $($entry.path)"}
    if(Test-Path -LiteralPath $dst){
        if(!(Test-Path -LiteralPath $dst -PathType Leaf) -or (Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -ne $entry.sha256){throw "Existing file differs; no overwrite: $($entry.path)"}
    }else{$pending+=@{Source=$src;Destination=$dst}}
}
Write-Host "Preflight passed: $($entries.Count) verified bundle files; $($pending.Count) new files."
if(!$Apply){Write-Host 'Dry run only. Add -Apply to install.';return}
foreach($item in $pending){
    New-Item -ItemType Directory -Force -Path (Split-Path $item.Destination)|Out-Null
    [IO.File]::Copy($item.Source,$item.Destination,$false)
}
Write-Host 'Installed additive QA files. No existing files overwritten; no database changes.'
