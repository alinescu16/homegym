# Installs the app, or sets it up again. Never needs administrator rights.
# For Windows PowerShell 5.1, so UTF-8 with BOM.
param([switch]$Tailscale)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Invoke-Step([string]$Name, [scriptblock]$Command) {
	Write-Host ''
	Write-Host "== $Name"
	& $Command
	if ($LASTEXITCODE -ne 0) {
		Write-Host ''
		Write-Host "Instalarea s-a oprit la pasul: $Name. Jurnalul e neatins. După ce rezolvi, rulează din nou."
		exit 1
	}
}

$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $node) {
	Write-Host 'Nu găsesc Node.js. Ia versiunea LTS de pe https://nodejs.org, instaleaz-o și rulează din nou, într-o fereastră nouă.'
	exit 1
}

Invoke-Step 'Verific ce e aici' { & $node.Source scripts/setup.mjs check }
# One that works goes on working whatever happens: it is stopped only by update.mjs, which
# puts the old build back and starts it again. It starts the task, so that comes first.
$isInstalled = Test-Path -LiteralPath (Join-Path $root 'build\index.js')
if (-not $isInstalled) {
	Invoke-Step 'Opresc aplicația' { & $node.Source scripts/service.mjs stop }
	Invoke-Step 'Instalez pachetele' { & npm.cmd ci }
	Invoke-Step 'Construiesc aplicația' { & npm.cmd run build }
}

Write-Host ''
Write-Host '== Pornirea odată cu Windows'
# The real path: version managers such as fnm give a link that is gone after a restart.
# Node writes UTF-8, and Windows would read a name such as "Ștefan" in its own old alphabet.
$encoding = [Console]::OutputEncoding
try {
	[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
	$nodePath = & $node.Source -p "require('fs').realpathSync(process.execPath)"
} finally {
	[Console]::OutputEncoding = $encoding
}
$launcher = Join-Path $root 'scripts\launcher.mjs'
$user = "$env:USERDOMAIN\$env:USERNAME"
try {
	# conhost --headless: without a window.
	$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument ('--headless "{0}" "{1}"' -f $nodePath, $launcher) -WorkingDirectory $root
	$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
	$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
	$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
	Register-ScheduledTask -TaskName 'HomeGym' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
} catch {
	Write-Host "Windows nu a primit pornirea automată: $($_.Exception.Message)"
	Write-Host 'Până se rezolvă, aplicația pornește cu npm.cmd start.'
	exit 1
}

if ($isInstalled) {
	Invoke-Step 'Refac aplicația' { & $node.Source scripts/update.mjs --rebuild }
} else {
	Invoke-Step 'Pornesc aplicația' { & $node.Source scripts/service.mjs start }
}
$words = @('finish')
if ($Tailscale) { $words += '--tailscale' }
Invoke-Step 'Gata' { & $node.Source scripts/setup.mjs @words }
exit 0
