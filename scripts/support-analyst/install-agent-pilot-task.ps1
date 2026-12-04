#Requires -Version 5.1
<#
.SYNOPSIS
  Agenda o ciclo shadow do agente local no PC (TAP-204).

.DESCRIPTION
  Tarefa: QuiverTap-SupportAnalyst-Agent-Pilot
  Roda a cada 15 min no logon do usuário atual. Não sobe watch PRD.
#>
[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$Status,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
$taskName = 'QuiverTap-SupportAnalyst-Agent-Pilot'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$script = Join-Path $PSScriptRoot 'run-agent-pilot-cycle.ps1'

if ($Status -or (-not $Install -and -not $Uninstall)) {
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if (-not $task) {
    Write-Host "Tarefa ${taskName}: ausente"
  } else {
    $info = Get-ScheduledTaskInfo -TaskName $taskName
    Write-Host "Tarefa ${taskName}: $($task.State); ultima=$($info.LastRunTime); resultado=$($info.LastTaskResult)"
  }
  if (-not $Install -and -not $Uninstall) { exit 0 }
}

if ($Uninstall) {
  if ($WhatIf) { Write-Host "WhatIf: removeria $taskName"; exit 0 }
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removida $taskName"
  exit 0
}

if ($Install) {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`" -EnvName prd" -WorkingDirectory "$repoRoot"
  $triggerLogon = New-ScheduledTaskTrigger -AtLogOn
  $triggerRepeat = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Days 3650)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 1)
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
  if ($WhatIf) {
    Write-Host "WhatIf: registraria ${taskName} a cada 15 min + AtLogOn -> $script"
    exit 0
  }
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($triggerLogon, $triggerRepeat) -Settings $settings -Principal $principal -Force | Out-Null
  Write-Host "Instalada ${taskName} (shadow Plane/Telegram off via run-agent-pilot-cycle.ps1)"
  exit 0
}
