$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
npm.cmd exec -- vitest run --testTimeout 20000 src/pages/guild_member/beigeReminderResult.test.ts src/pages/guild_member/OwnWars.test.tsx src/pages/guild_member/MemberOverview.test.tsx
exit $LASTEXITCODE
