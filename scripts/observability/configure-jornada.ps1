# Configura no Kibana a jornada do usuario (TAP-160): data view, buscas salvas e dashboard (DEV).
# Os arquivos sao gerados por: node scripts/observability/jornada-kibana.mjs --env <dev|prd> --write
[CmdletBinding()]
param([ValidateSet('dev', 'prd')][string]$Target = 'dev', [switch]$ConfirmPrd)

$ErrorActionPreference = 'Stop'
$script:ObsTarget = $Target
. (Join-Path $PSScriptRoot '_elastic-auth.ps1')
Assert-PrdMutationConfirmed -Confirmed:$ConfirmPrd

$ObsDir = Join-Path $ObsProjectRoot 'deploy\observability'
$ndjson = Join-Path $ObsDir "kibana-jornada-dashboard-$Target.ndjson"
foreach ($file in @($ndjson)) {
  if (-not (Test-Path -LiteralPath $file)) { throw "Arquivo ausente: $file (gere com jornada-kibana.mjs --env $Target --write)" }
}

function Write-Utf8NoBom {
  param([string]$Path, [string]$Content)
  [System.IO.File]::WriteAllText($Path, $Content, (New-Object System.Text.UTF8Encoding $false))
}

Write-Host "Quiver Tap - Jornada do usuario no Kibana ($Target)" -ForegroundColor Cyan

if ($Target -eq 'prd') {
  # TAP-209: o dashboard da jornada em PRD foi substituido pelos dashboards da trilha funcional
  # (backend/scripts/obs/kibana-dashboards-apply.ts) e apagado em 2026-12-04. Aqui so a regra.
  Write-Host '1. Dashboard da jornada aposentado em PRD (TAP-209); pulando import' -ForegroundColor Gray
} else {
Write-Host '1. Data view, buscas salvas, visualizacoes e dashboard...' -ForegroundColor Yellow
$authArgs = Get-ElasticCurlAuthArgs
$import = curl.exe -s -X POST "$KibanaBase/api/saved_objects/_import?overwrite=true" -H 'kbn-xsrf: true' @authArgs -F "file=@$ndjson"
$importResult = $import | ConvertFrom-Json
if (-not $importResult.success) {
  $errors = @($importResult.errors | ForEach-Object { "$($_.type)/$($_.id): $($_.error.type) $($_.error.message)" }) -join '; '
  throw "Import falhou ($($importResult.successCount) ok): $errors"
}
Write-Host "   OK $($importResult.successCount) objetos importados" -ForegroundColor Green
}

# TAP-209: a regra de surto de ui.error passou para backend/scripts/obs/kibana-alerts.ts (kibana-alerts-apply.ts).

Write-Host ''
Write-Host "Dashboard: $KibanaBase/app/dashboards#/view/quiver-tap-jornada-$Target" -ForegroundColor Gray
Write-Host "Discover:  $KibanaBase/app/discover#/view/quiver-tap-jornada-$Target-por-usuario" -ForegroundColor Gray
