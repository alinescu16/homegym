# Updates the app with the newest version of its repository, or from the bundle given.
# For Windows PowerShell 5.1, so UTF-8 with BOM.
param([string]$Bundle)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$node = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $node) {
	Write-Host 'Nu găsesc Node.js. Rulează întâi scripts\setup.ps1.'
	exit 1
}

$words = @(Join-Path $PSScriptRoot 'update.mjs')
if ($Bundle) {
	# One that is missing goes on as it was typed: update.mjs says so.
	if (Test-Path -LiteralPath $Bundle) { $Bundle = (Resolve-Path -LiteralPath $Bundle).ProviderPath }
	$words += $Bundle
}
& $node.Source @words
exit $LASTEXITCODE
