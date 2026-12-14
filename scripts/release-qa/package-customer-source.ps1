param([Parameter(Mandatory=$true)][string]$OutputZip)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$out=[IO.Path]::GetFullPath($OutputZip)
if ($out.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Output must be outside the project.' }
if ([IO.Path]::GetExtension($out) -ne '.zip' -or (Test-Path -LiteralPath $out)) { throw 'Choose a new .zip path.' }
$dirs=@('backend/src','backend/prisma','backend/scripts','frontend/src','frontend/public','scripts')
$required=@('package.json','package-lock.json','backend/package.json','backend/prisma7.config.ts','backend/prisma.generate.config.ts','frontend/package.json','frontend/index.html','frontend/vite.config.js','eslint.config.js','README.md')
$optional=@('.env.example','.gitignore','.prettierignore','.prettierrc.json','vercel.json','EMAIL_OTP_SETUP.md','AUTHORIZATION_POLICY_INVENTORY.md','SECURITY_PATCH_STATUS.md','SECURITY_AUDIT_REPORT.md','PRODUCTION_SECURITY_CHECKLIST.md','SECURE_DEPLOYMENT_GUIDE.md','BACKUP_AND_RECOVERY_GUIDE.md','RELEASE_QA_GUIDE.md','MIGRATION_AND_ROLLBACK_PLAN.md','PRODUCTION_SETUP.md','PRODUCTION_ACCEPTANCE.md','RELEASE_ENV_TEMPLATE.txt','FINAL_LOCAL_RELEASE_REPORT.md','FINAL_RELEASE_CHECKLIST.md','SECURITY_STATIC_REVIEW.md')
$selected=New-Object 'System.Collections.Generic.List[string]'
foreach($rel in $required){if(!(Test-Path -LiteralPath (Join-Path $root $rel) -PathType Leaf)){throw "Missing $rel"};$selected.Add($rel)}
foreach($rel in $optional){if(Test-Path -LiteralPath (Join-Path $root $rel) -PathType Leaf){$selected.Add($rel)}}
function Walk([string]$dir){
    $item=Get-Item -LiteralPath $dir -Force
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Reparse point in source tree'}
    foreach($child in Get-ChildItem -LiteralPath $dir -Force){
        if($child.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Reparse point in source tree'}
        if($child.PSIsContainer){
            if($child.Name -match '^(\.|node_modules$|dist$|coverage$|qa-artifacts$|backups?$|files$|generated$)'){continue}
            Walk $child.FullName
        } else {
            if($child.Name -match '^\.env|(?:secret|credential|private[-_]?key)' -or $child.Extension -notmatch '^\.(js|jsx|mjs|cjs|ts|tsx|json|css|html|svg|png|jpg|jpeg|webp|ico|webmanifest|prisma|sql|toml|md|ps1|txt)$'){continue}
            $selected.Add($child.FullName.Substring($root.Length+1).Replace('\','/'))
        }
    }
}
foreach($dir in $dirs){Walk (Join-Path $root $dir)}
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$temp="$out.partial"
if(Test-Path -LiteralPath $temp){throw 'Temporary output exists'}
$zip=[IO.Compression.ZipFile]::Open($temp,[IO.Compression.ZipArchiveMode]::Create)
try{
    foreach($rel in ($selected | Sort-Object -Unique)){
        $src=Join-Path $root $rel
        $item=Get-Item -LiteralPath $src -Force
        if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Reparse point: $rel"}
        if($item.Extension -match '^\.(js|jsx|mjs|cjs|ts|tsx|json|md|txt|ps1|sql|toml)$' -or $rel -eq '.env.example'){
            $content=[IO.File]::ReadAllText($src)
            # Narrow heuristic only. Never print matched secret text.
            if($content -match '-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}'){
                throw "Possible credential in $rel; review privately before packaging."
            }
        }
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$src,$rel,[IO.Compression.CompressionLevel]::Optimal)|Out-Null
    }
} catch { $zip.Dispose();Remove-Item -LiteralPath $temp -Force;throw }
finally { $zip.Dispose() }
Move-Item -LiteralPath $temp -Destination $out
Write-Host "Source archive created; not a production approval."
Get-FileHash -LiteralPath $out -Algorithm SHA256
