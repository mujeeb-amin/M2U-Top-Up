param()

$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$archivePath = Join-Path $projectRoot 'afghan-power-source.zip'
$temporaryPath = "$archivePath.tmp"

$directories = @(
  'backend/src', 'backend/prisma', 'backend/scripts',
  'frontend/src', 'frontend/public', 'scripts'
)
$rootFiles = @(
  '.env.example', '.gitignore', '.prettierignore', '.prettierrc.json',
  'README.md', 'FINAL_QA_REPORT.md', 'STAGE_PROGRESS.md',
  'NATIVE_POSTGRES_SETUP.md', 'package.json', 'package-lock.json',
  'eslint.config.js', 'backend/package.json', 'backend/prisma7.config.ts',
  'frontend/package.json', 'frontend/index.html', 'frontend/vite.config.js'
)
$files = New-Object 'System.Collections.Generic.List[string]'
foreach ($directory in $directories) {
  $path = Join-Path $projectRoot $directory
  if (-not (Test-Path -LiteralPath $path -PathType Container)) { throw "Missing source directory: $directory" }
  foreach ($file in (Get-ChildItem -LiteralPath $path -Recurse -File)) { $files.Add($file.FullName) }
}
foreach ($relative in $rootFiles) {
  $path = Join-Path $projectRoot $relative
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing source file: $relative" }
  $files.Add($path)
}
$files = @($files | Sort-Object -Unique)

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path -LiteralPath $temporaryPath) { Remove-Item -LiteralPath $temporaryPath -Force }
$zip = [System.IO.Compression.ZipFile]::Open($temporaryPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in $files) {
    $resolved = [System.IO.Path]::GetFullPath($file)
    if (-not $resolved.StartsWith($projectRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "Source path escaped project root: $resolved"
    }
    $entry = $resolved.Substring($projectRoot.Length + 1).Replace('\', '/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $resolved, $entry, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
Move-Item -LiteralPath $temporaryPath -Destination $archivePath -Force
$hash = Get-FileHash -LiteralPath $archivePath -Algorithm SHA256
Write-Output "Packed $($files.Count) source files: $archivePath"
Write-Output "SHA256 $($hash.Hash)"
