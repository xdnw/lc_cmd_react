$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
npm.cmd exec -- vitest run src/pages/war/assignments/assignmentSheets.test.ts src/appRoutes.test.ts src/components/cmd/useCommandExecution.test.ts src/components/cmd/CommandDialogForm.test.tsx
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& "$PSScriptRoot/lab.ps1" -Walkthrough assignment-sheets
exit $LASTEXITCODE
