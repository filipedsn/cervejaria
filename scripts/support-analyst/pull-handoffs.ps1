#Requires -Version 5.1
<#
.SYNOPSIS
  Copia handoffs sanitizados do Analyst no VPS para o inbox local do PC (Tailscale/SSH).

.DESCRIPTION
  Não processa LLM. Depois rode: npm run agent:once --prefix support-analyst

  Variáveis (ou parâmetros):
    SUPPORT_ANALYST_VPS_HOST  — host Tailscale/SSH do VPS
    SUPPORT_ANALYST_VPS_USER  — usuário SSH (default root)
    SUPPORT_ANALYST_VPS_HANDOFF_DIR — caminho remoto dos handoffs
#>
[CmdletBinding()]
param(
  [string]$VpsHost = $env:SUPPORT_ANALYST_VPS_HOST,
  [string]$VpsUser = $(if ($env:SUPPORT_ANALYST_VPS_USER) { $env:SUPPORT_ANALYST_VPS_USER } else { 'root' }),
  [string]$RemoteDir = $(if ($env:SUPPORT_ANALYST_VPS_HANDOFF_DIR) { $env:SUPPORT_ANALYST_VPS_HANDOFF_DIR } else { '/opt/cervejaria/deploy/runtime/support-analyst/handoffs' }),
  [string]$LocalInbox = ''
)

$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
if (-not $LocalInbox) {
  $LocalInbox = Join-Path $repoRoot 'deploy\runtime\support-analyst\handoffs\inbox'
}
if (-not $VpsHost) {
  Write-Error 'Informe -VpsHost ou SUPPORT_ANALYST_VPS_HOST (Tailscale).'
}

New-Item -ItemType Directory -Force -Path $LocalInbox | Out-Null
$target = "${VpsUser}@${VpsHost}:$RemoteDir/*.json"
Write-Host "Puxando $target -> $LocalInbox"
# scp is best-effort; missing remote files should not fail the scheduled task hard.
& scp -o BatchMode=yes -o StrictHostKeyChecking=accept-new $target $LocalInbox 2>&1 | Write-Host
if ($LASTEXITCODE -ne 0) {
  Write-Warning "scp exit $LASTEXITCODE (sem arquivos novos ou SSH indisponível)"
  exit 0
}
Write-Host 'OK. Próximo: npm run agent:once --prefix support-analyst'
exit 0
