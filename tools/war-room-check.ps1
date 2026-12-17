$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
npm.cmd exec -- vitest run src/pages/guild_member/WarRoomContinuation.test.tsx src/pages/guild_member/OwnWars.test.tsx src/pages/a2/alliance/allianceWars.test.ts src/pages/a2/alliance/counterResult.test.ts src/pages/a2/alliance/spyCounterResult.test.ts
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm.cmd exec -- eslint src/pages/a2/alliance/counterResult.ts src/pages/a2/alliance/counterResultContext.ts src/pages/a2/alliance/CounterRecommendations.tsx src/pages/a2/alliance/counterResult.test.ts src/pages/a2/alliance/spyCounterResult.ts src/pages/a2/alliance/SpyRecommendations.tsx src/components/cmd/AppliedCommandResult.tsx
exit $LASTEXITCODE
