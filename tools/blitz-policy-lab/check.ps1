# Offline strategy workshop. No backend, network, or package installation.
$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $files = @("kernel.ts", "world.ts", "policy.ts", "scenarios.ts", "run.ts", "kernel.test.ts", "world.test.ts", "campaign-operations.ts", "campaign-operations.test.ts", "run-operations.ts", "contact-scheduler.ts", "contact-scheduler.test.ts", "opportunity.ts", "opportunity.test.ts", "policy-search.ts", "policy-search.test.ts", "routine-policy.ts", "routine-policy.test.ts", "run-contacts.ts", "contact-interactions.ts", "contest-policy.ts", "contest-fixtures.ts", "contest-policy.test.ts", "run-contest.ts", "reservation-repair.ts", "reservation-repair.test.ts", "funding-opportunities.ts", "funding-opportunities.test.ts", "operation-policy.ts", "operation-policy.test.ts", "group-dispatch.ts", "group-dispatch.test.ts", "campaign-deployment.ts", "campaign-deployment.test.ts", "operational-doctrine.ts", "campaign-repair.ts", "campaign-allocation.ts", "campaign-capabilities.ts", "recovery-exercise.ts", "campaign-repair.test.ts")
    $tsc = Join-Path $PSScriptRoot "../../node_modules/typescript/bin/tsc"
    if (!(Test-Path $tsc)) { throw "Use the repository's already installed TypeScript dependency." }
    & node $tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --moduleResolution nodenext --allowImportingTsExtensions @files
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & node --experimental-strip-types --test kernel.test.ts world.test.ts campaign-operations.test.ts contact-scheduler.test.ts opportunity.test.ts policy-search.test.ts routine-policy.test.ts contest-policy.test.ts reservation-repair.test.ts funding-opportunities.test.ts operation-policy.test.ts group-dispatch.test.ts campaign-deployment.test.ts campaign-repair.test.ts
    exit $LASTEXITCODE
} finally { Pop-Location }
