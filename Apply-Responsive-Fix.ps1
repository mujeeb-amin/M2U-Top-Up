param(
    [string]$ProjectRoot = 'C:\xampp\htdocs\m2u-topup'
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
$target = Join-Path $root 'frontend\src\styles.css'
$patch = Join-Path $PSScriptRoot 'tablet-responsive.css'
if (!(Test-Path -LiteralPath $target -PathType Leaf)) {
    throw "Project stylesheet not found: $target"
}
if (!(Test-Path -LiteralPath $patch -PathType Leaf)) {
    throw 'Extract all ZIP files before running this installer.'
}
$utf8 = New-Object System.Text.UTF8Encoding($false, $true)
$current = [IO.File]::ReadAllText($target, $utf8)
$addition = [IO.File]::ReadAllText($patch, $utf8)
$begin = '/* BEGIN M2U TABLET RESPONSIVE FIX v1 */'
$end = '/* END M2U TABLET RESPONSIVE FIX v1 */'
if ($current.Contains($begin) -or $current.Contains($end)) {
    if ($current.Contains($addition.Trim())) {
        Write-Host 'Tablet fix already installed. No changes made.'
        exit 0
    }
    throw 'Existing tablet fix marker differs. Review manually; no changes made.'
}
foreach ($selector in @('.header-right', '.nav-search', '.dashboard-kpi-grid', '.dashboard-summary-flat-grid')) {
    if (!$current.Contains($selector)) {
        throw "Expected selector missing: $selector. No changes made."
    }
}
if (!$addition.Contains($begin) -or !$addition.Contains($end)) {
    throw 'Invalid patch markers.'
}
$backupDir = Join-Path $env:LOCALAPPDATA ('m2u-css-backups\' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
$backup = Join-Path $backupDir 'styles.css'
Copy-Item -LiteralPath $target -Destination $backup
if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash) {
    throw 'Backup verification failed. No changes made.'
}
try {
    [IO.File]::AppendAllText($target, "`r`n" + $addition + "`r`n", $utf8)
    $after = [IO.File]::ReadAllText($target, $utf8)
    if (!$after.StartsWith($current, [StringComparison]::Ordinal) -or !$after.Contains($addition.Trim())) {
        throw 'Post-install verification failed.'
    }
} catch {
    Copy-Item -LiteralPath $backup -Destination $target -Force
    throw
}
Write-Host 'Tablet responsive CSS installed. Existing CSS preserved.'
Write-Host "Backup: $backup"
Write-Host 'No application JavaScript, tests, dependencies or databases modified.'
