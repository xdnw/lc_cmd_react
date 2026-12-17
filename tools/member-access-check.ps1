param([switch]$Tests, [switch]$Typecheck, [switch]$Legacy, [switch]$Assignable, [switch]$Group)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($Tests) { npm.cmd exec -- vitest run src/components/cmd/memberAccessModel.test.ts src/components/cmd/memberAccessGroupModel.test.ts src/components/cmd/MemberRoleReceipt.test.ts src/components/cmd/SelectedMemberAccess.test.tsx; exit $LASTEXITCODE }
if ($Typecheck) { npm.cmd run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & node_modules\.bin\tsc.cmd --project tsconfig.node.json --noEmit --tsBuildInfoFile node_modules/.cache/member-access-node.tsbuildinfo; exit $LASTEXITCODE }
if ($Group) { node.exe lab/memberAccessGroupWalkthrough.mjs } elseif ($Legacy) { node.exe lab/memberAccessWalkthrough.mjs --legacy } elseif ($Assignable) { node.exe lab/memberAccessWalkthrough.mjs --assignable } else { node.exe lab/memberAccessWalkthrough.mjs }
exit $LASTEXITCODE
