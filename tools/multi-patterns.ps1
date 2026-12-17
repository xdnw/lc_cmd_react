param([switch]$Touch)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Touch) { node.exe lab/multiPatternsWalkthrough.mjs --touch-only }
else { node.exe lab/multiPatternsWalkthrough.mjs }
exit $LASTEXITCODE
