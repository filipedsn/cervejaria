# TAP-201 — reconcilia métricas de negócio ES ↔ Postgres (read-only).
# Uso:
#   .\scripts\observability\reconcile-negocio-metrics.ps1 -Target prd -Days 7
#   .\scripts\observability\reconcile-negocio-metrics.ps1 -Target prd -Days 7 -Slug churrasquinho-do-thiago -DatabaseUrl $env:RECONCILE_DATABASE_URL
#
# PRD Postgres: passe -DatabaseUrl (ou RECONCILE_DATABASE_URL). Sem isso, só imprime totais ES.
param(
  [ValidateSet('prd', 'dev')]
  [string]$Target = 'prd',
  [int]$Days = 7,
  [string]$Slug = '',
  [string]$DatabaseUrl = '',
  [double]$ThresholdPct = 1,
  [double]$ThresholdReais = 1
)

$ErrorActionPreference = 'Stop'
$script:ObsTarget = $Target
. (Join-Path $PSScriptRoot '_elastic-auth.ps1')

$root = $script:ObsProjectRoot
$index = if ($Target -eq 'prd') { 'metrics-generic.otel-prd*' } else { 'metrics-generic.otel-dev*' }

$to = [DateTimeOffset]::UtcNow
$from = $to.AddDays(-1 * [Math]::Abs($Days))
$fromIso = $from.ToString('o')
$toIso = $to.ToString('o')

$must = @(
  @{ term = @{ 'scope.name' = 'quiver-tap-business' } },
  @{ range = @{ '@timestamp' = @{ gte = $fromIso; lt = $toIso } } }
)
$mustNot = @(
  @{ term = @{ 'attributes.quiver.evento.tipo' = 'venda_avulsa' } }
)
if ($Slug) {
  $must += @{ term = @{ 'attributes.cervejaria.slug' = $Slug } }
}

$query = @{
  size = 0
  track_total_hits = $false
  query = @{
    bool = @{
      must = $must
      must_not = $mustNot
    }
  }
  aggs = @{
    vendas_centavos = @{ sum = @{ field = 'metrics.quiver.vendas.valor_centavos' } }
    comandas = @{ sum = @{ field = 'metrics.quiver.comandas.fechadas' } }
  }
} | ConvertTo-Json -Depth 12 -Compress

$tmpBody = Join-Path $env:TEMP "quiver-reconcile-es-$([guid]::NewGuid().ToString('N')).json"
$tmpEs = Join-Path $env:TEMP "quiver-reconcile-es-out-$([guid]::NewGuid().ToString('N')).json"
try {
  [IO.File]::WriteAllText($tmpBody, $query, [Text.UTF8Encoding]::new($false))
  Write-Host "ES ($Target) index=$index window=$Days d slug=$Slug" -ForegroundColor Cyan
  $raw = Invoke-Elastic -Method POST -Path "/${index}/_search" -BodyFile $tmpBody
  $parsed = $raw | ConvertFrom-Json
  $esOut = @{
    vendas_centavos = [double]($parsed.aggregations.vendas_centavos.value)
    comandas        = [double]($parsed.aggregations.comandas.value)
  }
  [IO.File]::WriteAllText($tmpEs, ($esOut | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))

  $db = if ($DatabaseUrl) { $DatabaseUrl } elseif ($env:RECONCILE_DATABASE_URL) { $env:RECONCILE_DATABASE_URL } else { '' }
  $nodeArgs = @(
    (Join-Path $PSScriptRoot 'reconcile-negocio-metrics.mjs'),
    '--es-json', $tmpEs,
    '--from', $fromIso,
    '--to', $toIso,
    '--threshold-pct', "$ThresholdPct",
    '--threshold-reais', "$ThresholdReais"
  )
  if ($Slug) { $nodeArgs += @('--slug', $Slug) }
  if ($db) { $nodeArgs += @('--db-url', $db) }

  Push-Location $root
  try {
    & node @nodeArgs
    $code = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($code -ne 0) { exit $code }
} finally {
  Remove-Item -Force $tmpBody, $tmpEs -ErrorAction SilentlyContinue
}
