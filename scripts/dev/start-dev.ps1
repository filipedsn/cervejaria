# Sobe backend (3002) e frontend (5202) em segundo plano.

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\_config.ps1"
. "$PSScriptRoot\..\prod\boot-dependencies.ps1"
. "$PSScriptRoot\dev-startup.ps1"

$paths = Get-DevPaths

$releaseManifest = Join-Path $paths.ProjectRoot 'deploy\dev-artifacts\manifest.json'
if (Test-Path -LiteralPath $releaseManifest -PathType Leaf) {
  & (Join-Path $PSScriptRoot 'start-dev-artifacts.ps1')
  exit $LASTEXITCODE
}

if (-not $paths.NpmCmd -or -not (Test-Path $paths.NpmCmd)) {
  Write-Host 'npm.cmd nao encontrado. Instale Node.js 24.' -ForegroundColor Red
  exit 1
}

$nodeDir = Split-Path $paths.NpmCmd -Parent
$env:Path = "$nodeDir;$env:Path"
$env:NODE_ENV = 'development'

. (Join-Path $PSScriptRoot '..\prod\_config.ps1')
Import-BackendEnvFile -BackendDir $paths.BackendDir -Environment development
# Keep service identity and opaque process instance ID for APM metrics; omit host, process, OS, container, and cloud metadata.
$env:OTEL_NODE_RESOURCE_DETECTORS = 'env,serviceinstance'
$devRevision = (& git -C $paths.ProjectRoot rev-parse HEAD 2>$null).Trim()
if ($devRevision -notmatch '^[a-f0-9]{40}$') { throw 'Nao foi possivel identificar a revisao DEV.' }
$env:RELEASE_SHA = $devRevision
$env:VITE_RELEASE_SHA = $devRevision

# OTel só no backend — frontend (Vite) não tem @elastic/opentelemetry-node.
$otelImport = '--import @elastic/opentelemetry-node'
$savedNodeOptions = $env:NODE_OPTIONS
$backendNodeOptions = $otelImport
if ($savedNodeOptions) {
  if ($savedNodeOptions -notlike '*opentelemetry-node*') {
    $backendNodeOptions = "$savedNodeOptions $otelImport"
  } else {
    $backendNodeOptions = $savedNodeOptions
  }
}

# Antes do prisma generate e da API: com o Docker ainda subindo, os dois ficam lentos demais.
# Os nomes sao os mesmos que o painel Ops confere (ops-panel/src/config.mjs).
Wait-DevContainers -Paths $paths -Names @('cervejaria-db-dev', 'elasticsearch') | Out-Null

Push-Location $paths.BackendDir
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'SilentlyContinue'
if (-not (Test-DevPortListening -Port $paths.BackendPort)) {
  & $paths.NpmCmd exec prisma generate *> $null
  if ($LASTEXITCODE -ne 0) {
    Write-DevLog -Paths $paths -Message 'prisma generate falhou (API parada) — reinicie dev apos fechar processos node.'
  }
} else {
  Write-DevLog -Paths $paths -Message 'prisma generate ignorado — API dev ativa na porta (evita EPERM no query engine).'
}
$ErrorActionPreference = $prevEap
Pop-Location

$env:NODE_OPTIONS = $backendNodeOptions
$backendOk = Start-DevService `
  -Paths $paths `
  -Label 'API dev' `
  -WorkingDir $paths.BackendDir `
  -PidFile $paths.BackendPidFile `
  -Port $paths.BackendPort `
  -StdoutLog $paths.BackendLog `
  -StderrLog $paths.BackendErrLog

# Vite não deve herdar NODE_OPTIONS do backend.
$env:NODE_OPTIONS = ''

$frontendOk = Start-DevService `
  -Paths $paths `
  -Label 'Frontend dev' `
  -WorkingDir $paths.FrontendDir `
  -PidFile $paths.FrontendPidFile `
  -Port $paths.FrontendPort `
  -StdoutLog $paths.FrontendLog `
  -StderrLog $paths.FrontendErrLog

if ($backendOk -or $frontendOk) {
  $backendOk = Test-DevPortListening -Port $paths.BackendPort
  $frontendOk = Test-DevPortListening -Port $paths.FrontendPort
}

if ($backendOk -and $frontendOk) {
  Write-Host "Dev no ar: http://localhost:$($paths.FrontendPort) (API :$($paths.BackendPort))" -ForegroundColor Green
  $lanIp = Get-DevLanIPv4
  if ($lanIp) {
    Write-Host "Celular / QR (mesma Wi-Fi): http://${lanIp}:$($paths.FrontendPort)" -ForegroundColor Cyan
    Write-Host "tapdev/tunnel externo nao e mais o caminho do DEV; use o IP da LAN com a porta $($paths.FrontendPort)." -ForegroundColor DarkGray
  } else {
    Write-Host "Abra no PC: http://localhost:$($paths.FrontendPort)" -ForegroundColor Cyan
  }
  exit 0
}

Write-Host 'Falha ao subir ambiente de desenvolvimento. Veja deploy/logs/dev-*.log' -ForegroundColor Red
exit 1
