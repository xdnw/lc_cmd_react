$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
npm.cmd exec -- vitest run src/components/api/SessionContext.test.tsx src/components/cmd/PersonalPreferences.test.tsx src/components/cmd/personalPreferenceModel.test.ts src/components/cmd/memberAccessModel.test.ts src/components/layout/GuildContextBar.test.tsx src/components/cmd/CommandDialogForm.test.tsx src/components/cmd/useCommandExecution.test.ts
exit $LASTEXITCODE
