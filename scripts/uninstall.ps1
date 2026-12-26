# Stops the app and its start with Windows. Deletes nothing: the log and its copies stay.
# For Windows PowerShell 5.1, so UTF-8 with BOM.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($node) {
	& $node.Source (Join-Path $PSScriptRoot 'service.mjs') stop
	if ($LASTEXITCODE -ne 0) { exit 1 }
}
if (Get-ScheduledTask -TaskName 'HomeGym' -ErrorAction SilentlyContinue) {
	Unregister-ScheduledTask -TaskName 'HomeGym' -Confirm:$false
}
if ($node) { & $node.Source (Join-Path $PSScriptRoot 'setup.mjs') uninstalled }
exit 0
