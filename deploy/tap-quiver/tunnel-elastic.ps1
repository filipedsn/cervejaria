# Túnel SSH: ES/Kibana do VPS (localhost) -> PC
# Uso: .\tunnel-elastic.ps1 -HostName <host> -User <user>
# Ou:  $env:TAP_ELASTIC_TUNNEL_HOST / $env:TAP_ELASTIC_TUNNEL_USER
# Depois: ES http://127.0.0.1:9200  |  Kibana http://127.0.0.1:5601
# Preferir Tailscale ou Cloudflare Access para Kibana (ver handoff).

param(
  [string]$KeyPath = (Join-Path $env:TEMP 'hstgr_vps_migrate'),
  [string]$HostName = $env:TAP_ELASTIC_TUNNEL_HOST,
  [string]$User = $env:TAP_ELASTIC_TUNNEL_USER
)

if (-not $HostName -or -not $User) {
  Write-Host "Informe -HostName e -User (ou TAP_ELASTIC_TUNNEL_HOST / TAP_ELASTIC_TUNNEL_USER)." -ForegroundColor Red
  Write-Host "Preferir Tailscale ou Access; nao versionar o host no script."
  exit 1
}

if (-not (Test-Path $KeyPath)) {
  Write-Host "Chave SSH nao encontrada: $KeyPath" -ForegroundColor Red
  Write-Host "Use a chave cadastrada no VPS (ed25519 sem passphrase) ou ajuste -KeyPath."
  exit 1
}

Write-Host "Abrindo tunel (Ctrl+C para fechar)..." -ForegroundColor Cyan
Write-Host "  Elasticsearch -> http://127.0.0.1:9200"
Write-Host "  Kibana        -> http://127.0.0.1:5601"
Write-Host "  user elastic / senha no arquivo .env local do stack no VPS (fora do Git)"
ssh -i $KeyPath -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -N `
  -L 9200:127.0.0.1:9200 `
  -L 5601:127.0.0.1:5601 `
  "${User}@${HostName}"
