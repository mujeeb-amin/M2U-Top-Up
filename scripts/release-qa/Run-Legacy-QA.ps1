param(
    [Parameter(Mandatory=$true)][string]$NpmCli,
    [string]$PgBin='C:\Program Files\PostgreSQL\18\bin',
    [string[]]$SelectedJobs=@()
)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$npmCliPath=(Resolve-Path -LiteralPath $NpmCli).Path
if((node $npmCliPath --version) -ne '11.21.3'){throw 'Validated npm 11.21.3 candidate required.'}
if((Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw|ConvertFrom-Json).name -ne 'm2u-topup'){throw 'Wrong project root.'}
$init=Join-Path $PgBin 'initdb.exe'
$ctl=Join-Path $PgBin 'pg_ctl.exe'
foreach($exe in @($init,$ctl)){if(!(Test-Path -LiteralPath $exe -PathType Leaf)){throw "Missing PostgreSQL tool: $exe"}}
$dir=Join-Path $env:LOCALAPPDATA ('m2u-legacy-qa-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir|Out-Null
$data=Join-Path $dir 'data'
$passwordFile=Join-Path $dir 'password.txt'
$serverLog=Join-Path $dir 'postgres.private.log'
$password=[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')
$shimDir=Join-Path $dir 'npm-bin'
New-Item -ItemType Directory -Path $shimDir|Out-Null
[IO.File]::WriteAllText((Join-Path $shimDir 'npm.cmd'),"@echo off`r`nnode `"$npmCliPath`" %*`r`n")
$keys=@('DATABASE_URL','DATABASE_URL_UNPOOLED','BACKUP_DATABASE_URL','QA_MAINTENANCE_URL','QA_CONFIRM_DISPOSABLE','QA_VERIFY_RESTORE','FRONTEND_ORIGIN','SMTP_HOST','SMTP_PORT','SMTP_SECURE','SMTP_ALLOW_INSECURE_TEST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM','QA_OTP_DIR','PATH','NODE_ENV','VERCEL')
$old=@{}
foreach($key in $keys){$old[$key]=[Environment]::GetEnvironmentVariable($key,'Process')}
$started=$false
$mock=$null
$results=@()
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
    & $ctl -D $data -l $serverLog -o "-h 127.0.0.1 -p $port" -w -t 30 start
    if($LASTEXITCODE -ne 0){throw 'Disposable PostgreSQL start failed.'}
    $started=$true
    $qaUrl="postgresql://qa_admin:${password}@127.0.0.1:${port}/postgres"
    $env:DATABASE_URL=$qaUrl
    $env:DATABASE_URL_UNPOOLED=$qaUrl
    $env:BACKUP_DATABASE_URL=$qaUrl
    $env:QA_MAINTENANCE_URL=$qaUrl
    $env:QA_CONFIRM_DISPOSABLE='YES'
    $env:QA_VERIFY_RESTORE='1'
    $env:FRONTEND_ORIGIN=''
    $otpDir=Join-Path $dir 'otp-private'
    New-Item -ItemType Directory -Path $otpDir|Out-Null
    $env:QA_OTP_DIR=$otpDir
    $smtpListener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $smtpListener.Start()
    try{$smtpPort=([Net.IPEndPoint]$smtpListener.LocalEndpoint).Port}finally{$smtpListener.Stop()}
    $mock=Start-Process -FilePath (Get-Command node).Source -ArgumentList @((Join-Path $root 'scripts/release-qa/mock-smtp.mjs'),[string]$smtpPort) -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $dir 'smtp.private.log') -RedirectStandardError (Join-Path $dir 'smtp.stderr.private.log')
    $smtpReady=$false
    for($attempt=0;$attempt -lt 100;$attempt++){
        if($mock.HasExited){throw 'Local mock SMTP exited during startup.'}
        $connection=[Net.Sockets.TcpClient]::new()
        try{$connection.Connect('127.0.0.1',$smtpPort);$smtpReady=$true;break}catch{Start-Sleep -Milliseconds 100}finally{$connection.Dispose()}
    }
    if(!$smtpReady){throw 'Local mock SMTP startup timed out.'}
    $env:SMTP_HOST='127.0.0.1'
    $env:SMTP_PORT=[string]$smtpPort
    $env:SMTP_SECURE='false'
    $env:SMTP_ALLOW_INSECURE_TEST='true'
    $env:SMTP_USER='qa'
    $env:SMTP_PASSWORD='qa'
    $env:SMTP_FROM='QA <qa@example.test>'
    $env:NODE_ENV='test'
    $env:VERCEL=''
    $env:PATH="$shimDir;$($old['PATH'])"
    $jobs=@('approval-settings-qa.mjs','archive-repro.mjs','edit-repro.mjs','notification-qa.mjs','organization-posting-qa.mjs','period-closing-qa.mjs','stock-adjustment-qa.mjs','transaction-modal-qa.mjs')
    if($SelectedJobs.Count){foreach($requested in $SelectedJobs){if($requested -notin $jobs){throw "Unknown QA workflow: $requested"}};$jobs=$SelectedJobs}
    foreach($name in $jobs){
        $log=Join-Path $dir ($name+'.private.log')
        $err=Join-Path $dir ($name+'.stderr.private.log')
        $previousPreference=$ErrorActionPreference
        try {
            $ErrorActionPreference='Continue'
            & node (Join-Path 'scripts' $name) 1> $log 2> $err
            $code=$LASTEXITCODE
        } finally {$ErrorActionPreference=$previousPreference}
        $results+=[pscustomobject]@{Task=$name;ExitCode=$code}
        Write-Host "$name exit $code"
    }
} finally {
    if($mock -and !$mock.HasExited){Stop-Process -Id $mock.Id -Force}
    if($otpDir -and (Test-Path -LiteralPath $otpDir)){Remove-Item -LiteralPath $otpDir -Recurse -Force}
    if(Test-Path -LiteralPath $passwordFile){Remove-Item -LiteralPath $passwordFile -Force}
    if($started){
        & $ctl -D $data -m fast -w -t 30 stop
        if($LASTEXITCODE -ne 0){Write-Warning "Disposable cluster stop failed; private directory retained: $dir"}
    }
    foreach($key in $keys){[Environment]::SetEnvironmentVariable($key,$old[$key],'Process')}
    Pop-Location
    $results|ConvertTo-Json -Depth 3|Set-Content -LiteralPath (Join-Path $dir 'summary.json') -Encoding UTF8
    Write-Host "Private QA reports: $dir"
}
if(@($results|Where-Object ExitCode -ne 0).Count){exit 1}
