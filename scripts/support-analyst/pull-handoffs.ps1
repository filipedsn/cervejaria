#Requires -Version 5.1
<#
.SYNOPSIS
  Copia handoffs sanitizados do Analyst no VPS para o inbox local do PC (Tailscale/SSH).

.DESCRIPTION
  Não processa LLM. Depois rode: npm run agent:once --prefix support-analyst

  No VPS o runtime do Analyst fica no volume Docker
  `tap-quiver_support_analyst_runtime` montado em `/app/runtime`.
  Este script tenta, nesta ordem:
    1) scp do diretório host do volume (padrão)
    2) docker cp via SSH se o volume ainda não tiver arquivos no path host

  Variáveis (ou parâmetros):
    SUPPORT_ANALYST_VPS_HOST  — alias SSH (ex.: quiver-vps) ou host Tailscale
    SUPPORT_ANALYST_VPS_USER  — usuário SSH (default root)
    SUPPORT_ANALYST_VPS_HANDOFF_DIR — path no host do VPS (default: volume Docker)
    SUPPORT_ANALYST_VPS_CONTAINER — nome do container (default quiver-tap-support-analyst)
#>
[CmdletBinding()]
param(
  [string]$VpsHost = $(if ($env:SUPPORT_ANALYST_VPS_HOST) { $env:SUPPORT_ANALYST_VPS_HOST } else { 'quiver-vps' }),
  [string]$VpsUser = $(if ($env:SUPPORT_ANALYST_VPS_USER) { $env:SUPPORT_ANALYST_VPS_USER } else { 'root' }),
  [string]$RemoteDir = $(if ($env:SUPPORT_ANALYST_VPS_HANDOFF_DIR) {
      $env:SUPPORT_ANALYST_VPS_HANDOFF_DIR
    } else {
      '/var/lib/docker/volumes/tap-quiver_support_analyst_runtime/_data/handoffs'
    }),
  [string]$Container = $(if ($env:SUPPORT_ANALYST_VPS_CONTAINER) {
      $env:SUPPORT_ANALYST_VPS_CONTAINER
    } else {
      'quiver-tap-support-analyst'
    }),
  [string]$LocalInbox = ''
)

$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
if (-not $LocalInbox) {
  $LocalInbox = Join-Path $repoRoot 'deploy\runtime\support-analyst\handoffs\inbox'
}
if (-not $VpsHost) {
  Write-Error 'Informe -VpsHost ou SUPPORT_ANALYST_VPS_HOST (Tailscale / alias SSH).'
}

New-Item -ItemType Directory -Force -Path $LocalInbox | Out-Null
$sshTarget = if ($VpsUser) { "${VpsUser}@${VpsHost}" } else { $VpsHost }
$sshArgs = @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', $sshTarget)

function Invoke-Remote {
  param([Parameter(Mandatory)][string]$RemoteCommand)
  & ssh @sshArgs $RemoteCommand
  return $LASTEXITCODE
}

# Ensure remote outbox exists (no-op if already present).
$null = Invoke-Remote "mkdir -p '$RemoteDir' && docker exec $Container mkdir -p /app/runtime/handoffs 2>/dev/null || true"

Write-Host "Puxando handoffs de ${sshTarget}:$RemoteDir -> $LocalInbox"
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
& scp @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new') "${sshTarget}:${RemoteDir}/*.json" $LocalInbox 2>&1 | ForEach-Object { Write-Host $_ }
$scpExit = $LASTEXITCODE
$ErrorActionPreference = $prevEap

if ($scpExit -ne 0) {
  Write-Host 'scp sem arquivos no path do volume; tentando docker cp via SSH...'
  $remoteTmp = '/tmp/quiver-tap-handoffs-pull'
  $prep = "rm -rf '$remoteTmp'; mkdir -p '$remoteTmp'; if docker exec $Container sh -c 'ls /app/runtime/handoffs/*.json >/dev/null 2>&1'; then docker cp ${Container}:/app/runtime/handoffs/. '$remoteTmp'/; else true; fi"
  $prepExit = Invoke-Remote $prep
  if ($prepExit -eq 0) {
    $ErrorActionPreference = 'Continue'
    & scp @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new') "${sshTarget}:${remoteTmp}/*.json" $LocalInbox 2>&1 | ForEach-Object { Write-Host $_ }
    $ErrorActionPreference = $prevEap
    $null = Invoke-Remote "rm -rf '$remoteTmp'"
  } else {
    Write-Warning "docker cp prep exit $prepExit (sem handoffs ou SSH/Docker indisponível)"
  }
}

$localCount = @(Get-ChildItem -Path $LocalInbox -Filter '*.json' -ErrorAction SilentlyContinue).Count
Write-Host "Inbox local: $localCount arquivo(s) JSON."
Write-Host 'OK. Próximo: npm run agent:once --prefix support-analyst'
exit 0
