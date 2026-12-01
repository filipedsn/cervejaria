#Requires -Version 5.1
<#
.SYNOPSIS
  Ciclo shadow do agente local (TAP-204): carrega env, puxa handoffs, roda agent:once.

.DESCRIPTION
  Modo piloto: Plane create e Telegram do agente devem permanecer false no env.
  Não faz deploy nem remediação. Seguro para tarefa agendada no PC.
#>
[CmdletBinding()]
param(
  [ValidateSet('prd', 'dev')]
  [string]$EnvName = 'prd',
  [switch]$SkipPull,
  [string]$Fixture = ''
)

$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $repoRoot

$envFile = Join-Path $repoRoot "deploy\runtime\support-analyst-$EnvName.env"
if (-not (Test-Path $envFile)) {
  Write-Error "Arquivo ausente: $envFile (copie do .example e configure shadow)."
}

Get-Content $envFile | ForEach-Object {
  $line = $_.Trim()
  if (-not $line -or $line.StartsWith('#')) { return }
  $eq = $line.IndexOf('=')
  if ($eq -lt 1) { return }
  $name = $line.Substring(0, $eq).Trim()
  $value = $line.Substring($eq + 1).Trim()
  if ($name -notlike 'SUPPORT_ANALYST_*') { return }
  Set-Item -Path "Env:$name" -Value $value
}

# Soft kill-switch (Ops pode desligar sem admin na tarefa Windows).
$agentEnabled = $env:SUPPORT_ANALYST_AGENT_ENABLED
if (-not $agentEnabled) { $agentEnabled = 'true' }
if ($agentEnabled -ne 'true') {
  Write-Host "=== TAP agent pilot cycle ($EnvName) PAUSADO (SUPPORT_ANALYST_AGENT_ENABLED=$agentEnabled) ==="
  exit 0
}

# Shadow hard-guard for the pilot cycle (even if env drifts).
$env:SUPPORT_ANALYST_AGENT_PLANE_CREATE = 'false'
$env:SUPPORT_ANALYST_AGENT_TELEGRAM = 'false'

Write-Host "=== TAP agent pilot cycle ($EnvName) shadow Plane=off Telegram=off ==="
if (-not $SkipPull -and -not $Fixture) {
  & (Join-Path $PSScriptRoot 'pull-handoffs.ps1')
}

$agentArgs = @('--env', $EnvName)
if ($Fixture) {
  $fixturePath = $Fixture
  if (-not [System.IO.Path]::IsPathRooted($fixturePath)) {
    $fromRepo = Join-Path $repoRoot $fixturePath
    $fromPackage = Join-Path (Join-Path $repoRoot 'support-analyst') $fixturePath
    if (Test-Path $fromRepo) { $fixturePath = $fromRepo }
    elseif (Test-Path $fromPackage) { $fixturePath = $fromPackage }
  }
  $agentArgs += @('--fixture', $fixturePath)
}

npm run agent:once --prefix support-analyst -- @agentArgs
exit $LASTEXITCODE
