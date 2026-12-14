param([string]$PgBin='C:\Program Files\PostgreSQL\18\bin')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if((Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw|ConvertFrom-Json).name -ne 'm2u-topup'){throw 'Wrong project root.'}
$init=Join-Path $PgBin 'initdb.exe'
$ctl=Join-Path $PgBin 'pg_ctl.exe'
$psql=Join-Path $PgBin 'psql.exe'
foreach($exe in @($init,$ctl,$psql)){if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw "Missing PostgreSQL tool: $exe"}}
$dir=Join-Path $env:LOCALAPPDATA ('m2u-backup-qa-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir|Out-Null
$data=Join-Path $dir 'data'
$passwordFile=Join-Path $dir 'password.txt'
$password=[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')
$keys=@('DATABASE_URL','DATABASE_URL_UNPOOLED','QA_DB_NAME','PGPASSWORD','NODE_ENV','VERCEL')
$old=@{}
foreach($key in $keys){$old[$key]=[Environment]::GetEnvironmentVariable($key,'Process')}
$started=$false
$passed=$false
Push-Location $root
try {
    [IO.File]::WriteAllText($passwordFile,$password)
    & $init -D $data -U qa_admin --auth=scram-sha-256 --pwfile=$passwordFile --encoding=UTF8 --no-locale 1> (Join-Path $dir 'init.private.log') 2>&1
    if($LASTEXITCODE -ne 0){throw 'Disposable initdb failed.'}
    Remove-Item -LiteralPath $passwordFile -Force
    $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $listener.Start()
    try{$port=([Net.IPEndPoint]$listener.LocalEndpoint).Port}finally{$listener.Stop()}
    if($port -eq 5432){throw 'Unexpected main PostgreSQL port.'}
    & $ctl -D $data -l (Join-Path $dir 'postgres.private.log') -o "-h 127.0.0.1 -p $port" -w -t 30 start
    if($LASTEXITCODE -ne 0){throw 'Disposable PostgreSQL start failed.'}
    $started=$true
    $name='m2u_scope_qa_'+[guid]::NewGuid().ToString('N').Substring(0,8)
    $env:PGPASSWORD=$password
    & $psql -h 127.0.0.1 -p $port -U qa_admin -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE `"$name`"" 1> (Join-Path $dir 'create.private.log') 2>&1
    if($LASTEXITCODE -ne 0){throw 'Disposable source database creation failed.'}
    $url="postgresql://qa_admin:${password}@127.0.0.1:${port}/${name}"
    $env:DATABASE_URL=$url
    $env:DATABASE_URL_UNPOOLED=$url
    $env:QA_DB_NAME=$name
    $env:NODE_ENV='test'
    $env:VERCEL=''
    $previousPreference=$ErrorActionPreference
    try {
        $ErrorActionPreference='Continue'
        & node .\node_modules\prisma\build\index.js migrate deploy --config backend/prisma7.config.ts 1> (Join-Path $dir 'migration.private.log') 2>&1
        $migrationExit=$LASTEXITCODE
    } finally {$ErrorActionPreference=$previousPreference}
    if($migrationExit -ne 0){throw 'Disposable source migrations failed.'}
    $rowId=[guid]::NewGuid().ToString()
    $sampleSql=Join-Path $dir 'sample.private.sql'
    [IO.File]::WriteAllText($sampleSql,"INSERT INTO public.`"Branch`" (id,name,code,`"updatedAt`") VALUES ('$rowId','Disposable backup QA','QA-BACKUP',now());`n")
    & $psql -h 127.0.0.1 -p $port -U qa_admin -d $name -v ON_ERROR_STOP=1 -f $sampleSql 1> (Join-Path $dir 'sample.private.log') 2>&1
    if($LASTEXITCODE -ne 0){throw 'Synthetic backup source row creation failed.'}
    $previousPreference=$ErrorActionPreference
    try {
        $ErrorActionPreference='Continue'
        & node scripts/restore-isolated-qa.mjs 1> (Join-Path $dir 'restore.private.log') 2> (Join-Path $dir 'restore.stderr.private.log')
        $restoreExit=$LASTEXITCODE
    } finally {$ErrorActionPreference=$previousPreference}
    if($restoreExit -ne 0){throw 'Disposable backup/restore verification failed.'}
    $passed=$true
    Write-Host 'BACKUP_RESTORE_QA_EXIT=0'
} finally {
    if(Test-Path -LiteralPath $passwordFile){Remove-Item -LiteralPath $passwordFile -Force}
    if($started){
        & $ctl -D $data -m fast -w -t 30 stop
        if($LASTEXITCODE -eq 0){
            $target=(Resolve-Path -LiteralPath $dir).Path
            if(!$target.StartsWith($env:LOCALAPPDATA+'\m2u-backup-qa-')){throw 'Unexpected cleanup path.'}
            Remove-Item -LiteralPath $target -Recurse -Force
        }else{Write-Warning "Disposable cluster not stopped; retained $dir"}
    }
    foreach($key in $keys){[Environment]::SetEnvironmentVariable($key,$old[$key],'Process')}
    Pop-Location
}
if(!$passed){exit 1}
