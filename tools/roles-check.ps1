param([switch]$Tests)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Tests) { & node_modules/.bin/vitest.cmd run src/pages/server/roles } else { node.exe src/pages/server/roles/aliasLab.mjs }
exit $LASTEXITCODE
