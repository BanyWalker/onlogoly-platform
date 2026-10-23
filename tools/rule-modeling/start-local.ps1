param(
    [int]$Port = 8080,
    [switch]$SeedDemoData
)

$ErrorActionPreference = 'Stop'
$apiDirectory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../services/api'))
$previousAddress = $env:SERVER_ADDRESS
$previousPort = $env:SERVER_PORT
try {
    $env:SERVER_ADDRESS = '127.0.0.1'
    $env:SERVER_PORT = [string]$Port
    Push-Location -LiteralPath $apiDirectory
    try {
        $mavenArguments = @('-B', '-ntp', 'spring-boot:run', '-Dspring-boot.run.profiles=default')
        if ($SeedDemoData) { $mavenArguments += '-Dspring-boot.run.arguments=--xiyuan.rules.seed-demo=true' }
        & .\mvnw.cmd @mavenArguments
        if ($LASTEXITCODE -ne 0) { throw "后端启动失败，退出码 $LASTEXITCODE" }
    } finally { Pop-Location }
} finally {
    $env:SERVER_ADDRESS = $previousAddress
    $env:SERVER_PORT = $previousPort
}
