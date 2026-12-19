. "$PSScriptRoot\dev-startup.ps1"
# Substitutos das funcoes de _config.ps1 e boot-dependencies.ps1: nenhum teste toca Docker, portas ou processos reais.
function Invoke-ProdDocker { param([string[]]$DockerArgs, [int]$TimeoutSeconds) }
function Test-DevPortListening { param([int]$Port) }
function Test-ManagedPidFile { param($PidFile, $ExpectedProcessNames) }
function Start-HiddenNpm { param($NpmCmd, $WorkingDirectory, $NpmArgs, $StdoutLog, $StderrLog) }
function Write-DevLog { param($Paths, $Message) }

Describe 'Espera dos containers do DEV' {
  Mock Write-DevLog { }
  Mock Start-Sleep { }

  It 'segue na hora quando todos estao prontos' {
    Mock Invoke-ProdDocker { 'running|healthy' }
    Wait-DevContainers -Paths @{} -Names @('banco', 'elastic') | Should Be $true
    Assert-MockCalled Start-Sleep -Scope It -Times 0 -Exactly
  }
  It 'manda cada argumento com espaco entre aspas, porque Start-Process nao poe' {
    Mock Invoke-ProdDocker { 'running|healthy' }
    Wait-DevContainers -Paths @{} -Names @('banco') | Out-Null
    Assert-MockCalled Invoke-ProdDocker -Scope It -Times 0 -Exactly -ParameterFilter { @($DockerArgs | Where-Object { $_ -match '\s' -and $_ -notmatch '^".*"$' }).Count -gt 0 }
    Assert-MockCalled Invoke-ProdDocker -Scope It -Times 1 -Exactly
  }
  It 'aceita container ligado que nao tem healthcheck' {
    Mock Invoke-ProdDocker { 'running|' }
    Wait-DevContainers -Paths @{} -Names @('banco') | Should Be $true
  }
  It 'espera enquanto o container ainda esta iniciando' {
    $script:consultas = 0
    Mock Invoke-ProdDocker { $script:consultas++; if ($script:consultas -lt 3) { 'running|starting' } else { 'running|healthy' } }
    Wait-DevContainers -Paths @{} -Names @('banco') | Should Be $true
    Assert-MockCalled Start-Sleep -Scope It -Times 2 -Exactly
  }
  It 'espera o Docker que ainda nao responde' {
    $script:consultas = 0
    Mock Invoke-ProdDocker { $script:consultas++; if ($script:consultas -lt 2) { $null } else { 'running|healthy' } }
    Wait-DevContainers -Paths @{} -Names @('banco') | Should Be $true
  }
  It 'nao gasta o prazo com container desligado e registra o motivo' {
    Mock Invoke-ProdDocker { 'exited|' }
    Wait-DevContainers -Paths @{} -Names @('elastic') | Should Be $false
    Assert-MockCalled Start-Sleep -Scope It -Times 0 -Exactly
    Assert-MockCalled Write-DevLog -Scope It -Times 1 -Exactly -ParameterFilter { $Message -like '*elastic*' }
  }
  It 'desiste no fim do prazo e registra quem faltou' {
    Mock Invoke-ProdDocker { 'running|starting' }
    Wait-DevContainers -Paths @{} -Names @('banco') -TimeoutSeconds 0 | Should Be $false
    Assert-MockCalled Write-DevLog -Scope It -Times 1 -Exactly -ParameterFilter { $Message -like '*banco*' }
  }
}

Describe 'Partida de um servico do DEV' {
  $servico = @{
    Paths = @{ NpmCmd = 'npm.cmd' }; Label = 'API dev'; WorkingDir = "$TestDrive"; Port = 65001
    PidFile = (Join-Path "$TestDrive" 'api.pid'); StdoutLog = ''; StderrLog = ''
  }
  Mock Write-DevLog { }
  Mock Start-Sleep { }
  Mock Stop-DevProcessTree { }
  Mock Get-NetTCPConnection { [pscustomobject]@{ OwningProcess = 4321 } }
  Mock Start-HiddenNpm { [pscustomobject]@{ Id = 1234; HasExited = $false } }

  It 'nao sobe de novo o que ja esta na porta' {
    Mock Test-DevPortListening { $true }
    Start-DevService @servico | Should Be $true
    Assert-MockCalled Start-HiddenNpm -Scope It -Times 0 -Exactly
  }
  It 'tenta de novo quando a primeira tentativa nao abre a porta' {
    $script:partidas = 0
    Mock Start-HiddenNpm { $script:partidas++; [pscustomobject]@{ Id = 1000 + $script:partidas; HasExited = $false } }
    Mock Test-DevPortListening { $script:partidas -ge 2 }
    Start-DevService @servico -TimeoutSeconds 0 | Should Be $true
    Assert-MockCalled Start-HiddenNpm -Scope It -Times 2 -Exactly
    Assert-MockCalled Stop-DevProcessTree -Scope It -Times 1 -Exactly -ParameterFilter { $ProcessId -eq 1001 }
    Get-Content $servico.PidFile | Should Be '4321'
  }
  It 'desiste depois da segunda tentativa sem deixar processo nem arquivo de PID' {
    Mock Test-DevPortListening { $false }
    Start-DevService @servico -TimeoutSeconds 0 | Should Be $false
    Assert-MockCalled Start-HiddenNpm -Scope It -Times 2 -Exactly
    Assert-MockCalled Stop-DevProcessTree -Scope It -Times 2 -Exactly
    Test-Path $servico.PidFile | Should Be $false
  }
  It 'nao espera o prazo inteiro quando o processo ja morreu' {
    Mock Test-DevPortListening { $false }
    Mock Start-HiddenNpm { [pscustomobject]@{ Id = 1234; HasExited = $true } }
    $inicio = Get-Date
    Start-DevService @servico -TimeoutSeconds 60 | Should Be $false
    ((Get-Date) - $inicio).TotalSeconds | Should BeLessThan 20
  }
}
