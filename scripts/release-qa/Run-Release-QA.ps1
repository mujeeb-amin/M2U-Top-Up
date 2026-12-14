param(
    [string]$PgBin='C:\Program Files\PostgreSQL\18\bin',
    [switch]$Browser,
    [switch]$DependencyAudit
)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$init=Join-Path $PgBin 'initdb.exe'
$ctl=Join-Path $PgBin 'pg_ctl.exe'
foreach($exe in @($init,$ctl)){if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw "Missing PostgreSQL tool: $exe"}}
if(!(Test-Path -LiteralPath (Join-Path $root 'node_modules\prisma\build\index.js'))){throw 'Install reviewed dependencies first.'}
if([int]((node --version).TrimStart('v').Split('.')[0]) -ne 24){throw 'Project requires Node.js 24.x.'}
$dir=Join-Path $env:LOCALAPPDATA ('m2u-release-qa-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir|Out-Null
$pgData=Join-Path $dir 'data'
$pwFile=Join-Path $dir 'password.txt'
$log=Join-Path $dir 'postgres.log'
$password=[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')
$envKeys=@('QA_MAINTENANCE_URL','QA_CONFIRM_DISPOSABLE','QA_CHROME_PATH','QA_PG_BIN')
$old=@{}
foreach($key in $envKeys){$old[$key]=[Environment]::GetEnvironmentVariable($key,'Process')}
$started=$false
$results=@()
Push-Location $root
try {
    # No existing database or PostgreSQL service is modified.
    [IO.File]::WriteAllText($pwFile,$password)
    & $init -D $pgData -U qa_admin --auth=scram-sha-256 --pwfile=$pwFile --encoding=UTF8 --no-locale
    if($LASTEXITCODE -ne 0){throw 'Disposable initdb failed.'}
    Remove-Item -LiteralPath $pwFile -Force
    $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $listener.Start()
    try{$port=([Net.IPEndPoint]$listener.LocalEndpoint).Port}finally{$listener.Stop()}
    if($port -eq 5432){throw 'Unexpected main PostgreSQL port.'}
    & $ctl -D $pgData -l $log -o "-h 127.0.0.1 -p $port" -w -t 30 start
    if($LASTEXITCODE -ne 0){throw 'Disposable PostgreSQL start failed.'}
    $started=$true
    $env:QA_MAINTENANCE_URL="postgresql://qa_admin:${password}@127.0.0.1:${port}/postgres"
    $env:QA_CONFIRM_DISPOSABLE='YES'
    $env:QA_PG_BIN=$PgBin
    $chrome='C:\Program Files\Google\Chrome\Application\chrome.exe'
    if($Browser -and (Test-Path -LiteralPath $chrome)){$env:QA_CHROME_PATH=$chrome}
    $jobs=@(
      @{Name='Guard and database unit tests';Args=@('--test','scripts/release-qa/guard.test.mjs','scripts/release-qa/db.test.mjs')},
      @{Name='Role / HTTP / financial QA';Args=@('scripts/release-qa/http-business.mjs')},
      @{Name='Historical migration';Args=@('scripts/release-qa/historical-upgrade.mjs')}
    )
    if($Browser){$jobs[1].Args+= '--browser'}
    if($DependencyAudit){$jobs+=@{Name='Dependency gate';Args=@('scripts/release-qa/dependency-gate.mjs')}}
    foreach($job in $jobs){
        Write-Host "`n=== $($job.Name) ==="
        $arguments=$job.Args
        & node @arguments
        $results+= [pscustomobject]@{Task=$job.Name;ExitCode=$LASTEXITCODE;Status=if($LASTEXITCODE -eq 0){'PASS'}else{'BLOCKED/FAIL'}}
    }
    $results|Format-Table -AutoSize
} finally {
    if(Test-Path -LiteralPath $pwFile){Remove-Item -LiteralPath $pwFile -Force}
    if($started){
        & $ctl -D $pgData -m fast -w -t 30 stop
        if($LASTEXITCODE -eq 0){Remove-Item -LiteralPath $dir -Recurse -Force}
        else{Write-Warning "Disposable cluster not stopped; retained $dir. Do not delete a running cluster."}
    }else{Write-Warning "Disposable setup did not complete; retained $dir for inspection."}
    foreach($key in $envKeys){[Environment]::SetEnvironmentVariable($key,$old[$key],'Process')}
    Pop-Location
}
if(@($results|Where-Object ExitCode -ne 0).Count -gt 0){exit 1}
Write-Host 'Selected QA passed. This is NOT production release approval.'
