param([switch]$Tests, [switch]$Lint)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Tests) { npm.cmd exec -- vitest run src/components/cmd/commandSearch.test.ts src/components/cmd/CmdList.test.tsx src/pages/commands/index.test.tsx src/components/cmd/CommandLauncher.test.tsx src/components/cmd/contextualNationActions.test.ts src/pages/home/index.test.tsx }
elseif ($Lint) { npm.cmd exec -- eslint src/components/cmd/commandSearch.ts src/components/cmd/commandSearch.test.ts src/components/cmd/CmdList.tsx src/pages/commands/index.tsx src/pages/commands/index.test.tsx }
else { node.exe lab/commandBrowser.mjs }
exit $LASTEXITCODE
