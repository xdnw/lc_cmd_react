$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
npm.cmd exec -- vitest run src/pages/announcements/announcementLifecycle.test.tsx src/pages/announcements/SelectedAnnouncementButton.test.tsx
exit $LASTEXITCODE
