$ErrorActionPreference = 'Stop'
$bin = 'C:\Program Files\PostgreSQL\18\bin'
$dump = Join-Path $bin 'pg_dump.exe'
$restore = Join-Path $bin 'pg_restore.exe'
if (!(Test-Path $dump) -or !(Test-Path $restore)) { throw 'PostgreSQL 18 command-line tools not found.' }
$dir = Join-Path $env:USERPROFILE 'm2u-private-backups'
New-Item -ItemType Directory -Force $dir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$path = Join-Path $dir "m2u-$stamp.dump"
& $dump -h 127.0.0.1 -p 5432 -U m2u_admin -d m2u_topup -Fc -W -f $path
if ($LASTEXITCODE -ne 0) { throw 'pg_dump failed. Archive is not verified.' }
& $restore -l $path | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Archive listing failed.' }
Get-FileHash $path -Algorithm SHA256
Write-Host "Backup saved: $path. Contains sensitive data; restrict access. Archive listing is not a restore test."
