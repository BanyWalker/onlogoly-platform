param(
    [Parameter(Mandatory = $true)]
    [int]$ExpectedProcessId,
    [int]$Port = 8080
)

$ErrorActionPreference = 'Stop'
$platformDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$apiDirectory = Join-Path $platformDirectory 'services/api'
$workspace = Join-Path $platformDirectory 'services/workspace-data/workspaces/ENV-OM-001'
$jarPath = Join-Path $apiDirectory 'target/yuan-ontology-api-0.0.1-SNAPSHOT.jar'
if (-not (Test-Path -LiteralPath $jarPath)) { throw '请先在 services/api 执行 .\mvnw.cmd -B -ntp verify 生成后端程序' }

$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $listener -or $listener.OwningProcess -ne $ExpectedProcessId) { throw '端口上的进程已改变，请重新核对，未停止任何服务' }
$oldProcess = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $ExpectedProcessId)
if ($oldProcess.Name -ne 'java.exe' -or $oldProcess.CommandLine -notmatch 'com\.xiyuan\.ontology\.OntologyApiApplication|(?:^|[\\/\s"])(?:yuan-)?ontology-api-0\.0\.1-SNAPSHOT\.jar(?:["\s]|$)') {
    throw '当前进程不是硕元本体平台 Java 后端，未停止任何服务'
}

$taskDirectory = Join-Path $platformDirectory ('.tmp/rule-demo-restart-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $taskDirectory | Out-Null
$beforeHashes = @()
foreach ($relative in @('.store/current.json', '.facts-store/current.json', 'service-integrations.json', 'mcp-services.json')) {
    $path = Join-Path $workspace $relative
    if (Test-Path -LiteralPath $path) { $beforeHashes += [pscustomobject]@{ Path = $relative; Hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash } }
}
$beforeHashes | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskDirectory 'before-hashes.json') -Encoding UTF8
Write-Output ('停止已核对的旧后端 PID ' + $ExpectedProcessId)
Stop-Process -Id $ExpectedProcessId
for ($attempt = 0; $attempt -lt 50; $attempt++) {
    if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 200
}
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw '端口尚未释放，未启动第二个写进程' }
Copy-Item -LiteralPath $workspace -Destination (Join-Path $taskDirectory 'workspace-before') -Recurse -Force

$javaPath = $oldProcess.ExecutablePath
if (-not $javaPath) { $javaPath = (Get-Command java.exe).Source }
$runtimeArguments = @('-jar', ('"' + $jarPath + '"'), ('"--xiyuan.workspace.dir=' + $workspace + '"'), '--server.address=127.0.0.1', ('--server.port=' + $Port), '--xiyuan.rules.seed-demo=true', '--debug=false')
$newProcess = Start-Process -FilePath $javaPath -ArgumentList $runtimeArguments -WorkingDirectory $apiDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskDirectory 'api.stdout.log') -RedirectStandardError (Join-Path $taskDirectory 'api.stderr.log') -PassThru
[pscustomobject]@{ ProcessId = $newProcess.Id; Workspace = $workspace; BaseUrl = ('http://127.0.0.1:' + $Port) } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $taskDirectory 'runtime.json') -Encoding UTF8

$capabilities = $null
for ($attempt = 0; $attempt -lt 40; $attempt++) {
    if ($newProcess.HasExited) { throw ('后端启动失败，请查看 ' + $taskDirectory) }
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $Port + '/api/v1/rule-model/capabilities') -TimeoutSec 2
        $readiness = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $Port + '/actuator/health/readiness') -TimeoutSec 2
        if ($response.StatusCode -eq 200 -and ($readiness.Content | ConvertFrom-Json).status -eq 'UP') { $capabilities = $response.Content | ConvertFrom-Json; break }
    } catch { Start-Sleep -Milliseconds 500 }
}
if (-not $capabilities -or -not $capabilities.data.storageAvailable) { throw ('规则模块未就绪，请查看 ' + $taskDirectory) }
$response = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $Port + '/api/v1/rule-model/resources?limit=200') -TimeoutSec 10
$resources = ($response.Content | ConvertFrom-Json).data
$changed = @()
foreach ($entry in $beforeHashes) {
    if ((Get-FileHash -LiteralPath (Join-Path $workspace $entry.Path) -Algorithm SHA256).Hash -ne $entry.Hash) { $changed += $entry.Path }
}
$result = [pscustomobject]@{ ProcessId = $newProcess.Id; RuleApiStatus = 200; ResourceCount = $resources.total; OtherStorageChanged = $changed; Backup = (Join-Path $taskDirectory 'workspace-before') }
$result | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $taskDirectory 'verification.json') -Encoding UTF8
$result | Format-List
Write-Output '后端已更新并导入示例，请刷新规则建模页面，无需登录即可建模。'
