# Partida do DEV: espera os containers e sobe cada servico com prazo e nova tentativa.
# Usa funcoes de scripts/dev/_config.ps1 e scripts/prod/boot-dependencies.ps1, carregados por quem chama.

# Ligar a API junto com o Docker fazia as duas coisas disputarem CPU e disco, e ela perdia o prazo.
# Nao bloqueia a partida: no fim do prazo, ou com container desligado, registra e segue.
function Wait-DevContainers {
  param(
    [hashtable]$Paths,
    [string[]]$Names,
    [int]$TimeoutSeconds = 120
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $waiting = @($Names)
  $stopped = @()
  while ($true) {
    $stillWaiting = @()
    foreach ($name in $waiting) {
      # As aspas vao dentro do argumento: Start-Process junta a lista com espacos e partiria o formato.
      $state = Invoke-ProdDocker -DockerArgs @('inspect', '--format', '"{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}"', $name) -TimeoutSeconds 10
      if ($state -in @('running|healthy', 'running|')) { continue }
      # Sem resposta: Docker ainda iniciando. running/restarting: container ainda iniciando.
      if (-not $state -or $state -match '^(running|restarting)\|') { $stillWaiting += $name } else { $stopped += $name }
    }
    $waiting = $stillWaiting
    if ($waiting.Count -eq 0 -or (Get-Date) -ge $deadline) { break }
    Start-Sleep -Seconds 3
  }

  if ($stopped.Count) { Write-DevLog -Paths $Paths -Message "Container desligado: $($stopped -join ', '). Partida segue sem ele." }
  if ($waiting.Count) { Write-DevLog -Paths $Paths -Message "Container nao ficou pronto em ${TimeoutSeconds}s: $($waiting -join ', '). Partida segue assim mesmo." }
  return ($stopped.Count + $waiting.Count) -eq 0
}

function Stop-DevProcessTree {
  param([int]$ProcessId)
  $ErrorActionPreference = 'SilentlyContinue'
  & taskkill.exe /PID $ProcessId /T /F 2>$null | Out-Null
}

function Start-DevService {
  param(
    [hashtable]$Paths,
    [string]$Label,
    [string]$WorkingDir,
    [string]$PidFile,
    [int]$Port,
    [string]$StdoutLog,
    [string]$StderrLog,
    [int]$TimeoutSeconds = 180,
    [int]$MaxAttempts = 2
  )

  if (Test-DevPortListening -Port $Port) {
    Write-DevLog -Paths $Paths -Message "$Label ja esta na porta $Port."
    return $true
  }

  if (Test-Path $PidFile) {
    # O PID pode ser de boot anterior/reutilizado. Nao encerre por numero: a
    # porta e a evidencia operacional; o arquivo antigo e apenas descartado.
    $identity = Test-ManagedPidFile -PidFile $PidFile -ExpectedProcessNames @('node.exe')
    if ($identity.State -eq 'REUSED') {
      Write-DevLog -Paths $Paths -Message "$Label PID $($identity.ProcessId) reutilizado; referencia descartada sem encerrar processo alheio."
    }
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
  }

  for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
    $proc = Start-HiddenNpm `
      -NpmCmd $Paths.NpmCmd `
      -WorkingDirectory $WorkingDir `
      -NpmArgs @('run', 'dev') `
      -StdoutLog $StdoutLog `
      -StderrLog $StderrLog

    Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII
    Write-DevLog -Paths $Paths -Message "$Label iniciado PID $($proc.Id) porta $Port (tentativa $attempt de $MaxAttempts)."

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
      Start-Sleep -Seconds 2
      if (Test-DevPortListening -Port $Port) {
        $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
          Select-Object -First 1 -ExpandProperty OwningProcess
        if ($listener) {
          Set-Content -Path $PidFile -Value $listener -Encoding ASCII
        }
        return $true
      }
    } while (-not $proc.HasExited -and (Get-Date) -lt $deadline)

    $reason = if ($proc.HasExited) { 'encerrou sozinho' } else { "nao abriu a porta $Port em ${TimeoutSeconds}s" }
    Stop-DevProcessTree -ProcessId $proc.Id
    Remove-Item -LiteralPath $PidFile -Force -ErrorAction SilentlyContinue
    Write-DevLog -Paths $Paths -Message "$Label $reason; arvore PID $($proc.Id) encerrada (tentativa $attempt de $MaxAttempts)."
  }

  return $false
}
