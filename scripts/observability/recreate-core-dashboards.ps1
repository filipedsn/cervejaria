# TAP-199 — apaga dashboards/viz TSVB antigos do Kibana e importa os 3 core (aggs).
# Uso:
#   .\scripts\observability\recreate-core-dashboards.ps1 -Target prd -ConfirmPrd
param(
  [ValidateSet('prd', 'dev')]
  [string]$Target = 'prd',
  [switch]$ConfirmPrd,
  [switch]$SkipDelete
)

$ErrorActionPreference = 'Stop'
if ($Target -eq 'prd' -and -not $ConfirmPrd) {
  throw 'Alvo PRD exige -ConfirmPrd (autorizacao explicita).'
}

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$build = Join-Path $PSScriptRoot 'build-core-dashboards.mjs'
$ndjson = Join-Path $root 'deploy\observability\quiver-tap-dashboards-core.ndjson'

node $build
if (-not (Test-Path -LiteralPath $ndjson)) { throw "NDJSON ausente: $ndjson" }

$script:ObsTarget = $Target
. (Join-Path $PSScriptRoot '_elastic-auth.ps1')
Assert-PrdMutationConfirmed -Confirmed:($ConfirmPrd.IsPresent -or $Target -ne 'prd')
$KibanaBase = $script:KibanaBase
if (-not $KibanaBase) { $KibanaBase = $env:KIBANA_URL.TrimEnd('/') }

function Invoke-Kbn([string]$Method, [string]$Path, [string]$Body = $null) {
  $authArgs = Get-ElasticCurlAuthArgs
  $args = @('-sS', '--max-time', '60', '-X', $Method, "$KibanaBase$Path", '-H', 'kbn-xsrf: true') + $authArgs
  if ($null -ne $Body) {
    $tmp = [IO.Path]::GetTempFileName()
    [IO.File]::WriteAllText($tmp, $Body, [Text.UTF8Encoding]::new($false))
    $args += @('-H', 'Content-Type: application/json', '--data-binary', "@$tmp")
    try { return & curl.exe @args } finally { Remove-Item -Force $tmp -ErrorAction SilentlyContinue }
  }
  return & curl.exe @args
}

$oldDashIds = @(
  'quiver-tap-observability-business',
  'quiver-tap-observability-infra',
  'quiver-tap-observability-prd',
  'quiver-tap-observability-slo',
  'quiver-tap-observability-dev'
)
$oldVizIds = @(
  'quiver-tap-viz-biz-comandas',
  'quiver-tap-viz-biz-vendas',
  'quiver-tap-viz-biz-transacoes',
  'quiver-tap-viz-httpcheck-infra',
  'quiver-tap-viz-cpu-host-infra',
  'quiver-tap-viz-mem-host-infra',
  'quiver-tap-viz-eventloop-prd',
  'quiver-tap-viz-cpu-prd',
  'quiver-tap-viz-heap-prd',
  'quiver-tap-viz-slo-public-ready',
  'quiver-tap-viz-slo-origin-ready',
  'quiver-tap-viz-slo-transacao-fail',
  'quiver-tap-viz-eventloop-dev',
  'quiver-tap-viz-cpu-dev',
  'quiver-tap-viz-heap-dev'
)

if (-not $SkipDelete) {
  Write-Host "1. Removendo dashboards/viz antigos em $Target..." -ForegroundColor Yellow
  foreach ($id in $oldDashIds) {
    $r = Invoke-Kbn -Method DELETE -Path ("/api/saved_objects/dashboard/{0}?force=true" -f $id)
    Write-Host "   dashboard $id : $r" -ForegroundColor Gray
  }
  foreach ($id in $oldVizIds) {
    $r = Invoke-Kbn -Method DELETE -Path ("/api/saved_objects/visualization/{0}?force=true" -f $id)
    Write-Host "   viz $id : $r" -ForegroundColor Gray
  }
}

Write-Host '2. Importando dashboards core + API...' -ForegroundColor Yellow
Write-Host '   (Data Views semânticos: rode configure-kibana.ps1 -Target prd -ConfirmPrd)' -ForegroundColor Gray
$authArgs = Get-ElasticCurlAuthArgs
node (Join-Path $PSScriptRoot 'build-api-dashboard.mjs') | Out-Null
$apiNdjson = Join-Path $root 'deploy\observability\quiver-tap-dashboards-api.ndjson'
foreach ($file in @($ndjson, $apiNdjson)) {
  if (-not (Test-Path -LiteralPath $file)) { throw "NDJSON ausente: $file" }
  $import = & curl.exe -sS --max-time 120 -X POST "$KibanaBase/api/saved_objects/_import?overwrite=true" `
    -H 'kbn-xsrf: true' @authArgs -F "file=@$file"
  Write-Host $import
  if ($import -notmatch '"success"\s*:\s*true' -and $import -notmatch '"successCount"\s*:\s*[1-9]') {
    throw "Import falhou ($file): $import"
  }
}

Write-Host ''
Write-Host 'Dashboards:' -ForegroundColor Green
Write-Host "  Negocio:      $KibanaBase/app/dashboards#/view/quiver-tap-dash-negocio"
Write-Host "  Infra:        $KibanaBase/app/dashboards#/view/quiver-tap-dash-infra"
Write-Host "  Performance:  $KibanaBase/app/dashboards#/view/quiver-tap-dash-performance"
Write-Host "  API:          $KibanaBase/app/dashboards#/view/quiver-tap-dash-api"
