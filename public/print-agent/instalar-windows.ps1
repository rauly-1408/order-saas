# Windows PowerShell 5.1. Run once as the Windows user who operates the POS.
$ErrorActionPreference = 'Stop'
try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $taskName = 'NORAPP Print Agent ' + $identity.User.Value
    $folder = Join-Path $env:LOCALAPPDATA 'NORAPP\PrintAgent'
    $config = Join-Path $folder 'config.xml'
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        throw 'El arranque automatico ya esta configurado. Consulta la guia para modificarlo o retirarlo.'
    }

    $node = (Get-Command node.exe -CommandType Application).Source
    $version = & $node --version
    $major = [regex]::Match([string]$version, '^v(\d+)\.')
    if (-not $major.Success -or [int]$major.Groups[1].Value -lt 18) {
        throw 'Hace falta Node.js LTS (18 o posterior).'
    }
    $path = Read-Host 'Ruta del agent.js que ya funciona (Enter = C:\impresion\agent.js)'
    if (-not $path) { $path = 'C:\impresion\agent.js' }
    $path = (Resolve-Path -LiteralPath $path.Trim('"')).Path
    if ((Split-Path -Leaf $path) -ne 'agent.js' -or -not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw 'Selecciona el archivo agent.js existente de NORAPP.'
    }
    $url = Read-Host 'Direccion de NORAPP (Enter = https://order-saas-delta.vercel.app)'
    if (-not $url) { $url = 'https://order-saas-delta.vercel.app' }
    $uri = [Uri]$url
    if (-not $uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or $uri.AbsolutePath -ne '/') {
        throw 'Introduce solo el origen HTTPS de NORAPP, sin rutas ni parametros.'
    }
    $url = $uri.GetLeftPart([UriPartial]::Authority)
    $store = Read-Host 'ID de sucursal (obligatorio si hay varios locales; Enter solo si no utilizas sucursales)'
    $token = Read-Host 'Pega el token actual de Configuracion > Impresoras (no se mostrara)' -AsSecureString
    if ($token.Length -eq 0) { throw 'El token no puede estar vacio.' }

    Write-Host 'Cierra el agente manual anterior y retira su acceso de Inicio, si existe. No cierres el TPV.'
    Write-Host 'No instales dos agentes para las mismas impresoras.'
    if ((Read-Host 'Escribe SI cuando el agente anterior este detenido') -cne 'SI') {
        throw 'Instalacion cancelada; no se ha modificado la configuracion.'
    }
    # Avoid starting another agent while a manually launched one is still running.
    $existing = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -match '(?i)(?:^|[\\/"\s])agent\.js(?:["\s]|$)' }
    if ($existing) { throw 'Todavia hay un agent.js en marcha. Deten el anterior y vuelve a ejecutar este instalador.' }

    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    # SecureString exported on Windows is protected by DPAPI for this Windows user.
    [pscustomobject]@{ node = $node; agent = $path; url = $url; store = $store; token = $token } |
        Export-Clixml -LiteralPath $config -Force

    # No token in the task definition or in node's command-line arguments.
    $runner = @'
$ErrorActionPreference = 'Stop'
try {
    $existing = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -match '(?i)(?:^|[\\/"\s])agent\.js(?:["\s]|$)' }
    if ($existing) { exit 1 }
    $cfg = Import-Clixml -LiteralPath (Join-Path $env:LOCALAPPDATA 'NORAPP\PrintAgent\config.xml')
    $env:ORDER_SAAS_URL = $cfg.url
    $env:ORDER_SAAS_STORE = $cfg.store
    $credential = New-Object System.Management.Automation.PSCredential('norapp', $cfg.token)
    $env:ORDER_SAAS_PRINT_TOKEN = $credential.GetNetworkCredential().Password
    Set-Location -LiteralPath (Split-Path -Parent $cfg.agent)
    & $cfg.node $cfg.agent
    exit 1
} finally {
    Remove-Item Env:ORDER_SAAS_PRINT_TOKEN -ErrorAction SilentlyContinue
}
'@
    $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($runner))
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $action = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $encoded"
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $taskName -Description 'NORAPP: agente de impresion al iniciar sesion' -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Write-Host 'Arranque automatico registrado. Comprueba Agente conectado e Imprimir prueba en NORAPP.'
    Write-Host 'Reinicia Windows e inicia sesion con esta misma cuenta para verificarlo.'
} catch {
    Write-Host ('No se pudo completar: ' + $_.Exception.Message) -ForegroundColor Red
} finally {
    Read-Host 'Pulsa Enter para cerrar' | Out-Null
}
