param([switch]$Check, [switch]$Typecheck, [switch]$CityBuildTests, [switch]$CommandCheck, [switch]$AdapterCheck, [switch]$RosterCheck, [switch]$RosterTests, [switch]$MemberTransferTests, [switch]$PersonalEconomyTests, [switch]$BulkTransferTests, [switch]$NationTests, [switch]$GrowthTests, [switch]$InspectionTests, [switch]$BlitzTests, [switch]$BankTests, [ValidatePattern("^[a-z][a-z0-9-]*$")][string]$Walkthrough, [ValidateRange(1024,65535)][int]$Port)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($PSBoundParameters.ContainsKey("Port")) { $env:LC_LAB_PORT = [string]$Port }
if ($CityBuildTests) { npm.cmd exec -- vitest run src/components/cmd/CityBuildInput.test.tsx src/components/cmd/cityBuildResults.test.ts }
elseif ($InspectionTests) { npm.cmd exec -- vitest run src/components/ui/shared-inspection.test.tsx }
elseif ($BlitzTests) { npm.cmd exec -- vitest run src/pages/war/blitz/blitzState.test.ts src/pages/war/blitz/BlitzControlBands.test.tsx src/pages/war/blitz/index.test.tsx }
elseif ($BankTests) { npm.cmd exec -- vitest run src/components/cmd/memberHoldContext.test.ts src/pages/balance/index.test.tsx src/pages/balance/DepositAction.test.tsx src/pages/balance/withdrawal.test.ts src/components/cmd/bankAlerts.test.ts src/components/cmd/bankResolution.test.ts src/components/cmd/useCommandExecution.test.ts }
elseif ($Typecheck) { npm.cmd run typecheck; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; & node_modules\.bin\tsc.cmd --project tsconfig.node.json --noEmit --tsBuildInfoFile node_modules/.cache/lab-node.tsbuildinfo }
elseif ($GrowthTests) { npm.cmd exec -- vitest run src/components/cmd/growthCostModel.test.ts src/components/cmd/growthProjectModel.test.ts src/components/cmd/growthResearchModel.test.ts src/components/cmd/growthFundingModel.test.ts }
elseif ($NationTests) { npm.cmd exec -- vitest run src/components/cmd/growthCostModel.test.ts src/components/cmd/growthProjectModel.test.ts src/components/cmd/growthResearchModel.test.ts src/pages/a2/nation/nationModel.test.ts src/appRoutes.test.ts src/components/cmd/contextualNationActions.test.ts }
elseif ($RosterTests) { npm.cmd run test -- src/components/cmd/contextualNationActions.test.ts src/pages/a2/nations/rosterModel.test.ts }
elseif ($BulkTransferTests) { npm.cmd exec -- vitest run src/components/cmd/bulkTransferSheet.test.ts src/components/cmd/useCommandExecution.test.ts src/components/cmd/CommandDialogForm.test.tsx }
elseif ($PersonalEconomyTests) { npm.cmd exec -- vitest run src/components/cmd/personalEconomyResults.test.ts src/components/cmd/nationRevenueResult.test.ts }
elseif ($MemberTransferTests) { npm.cmd exec -- vitest run src/components/cmd/contextualNationActions.test.ts src/components/cmd/CommandLauncher.test.tsx src/components/cmd/CommandComponent.test.tsx src/components/cmd/MapInput.test.tsx src/components/cmd/useCommandExecution.test.ts }
elseif ($Walkthrough -eq "checked-actions-tests") { npm.cmd exec -- vitest run src/components/cmd/NationContextActionButtons.test.tsx src/components/cmd/SelectedMemberAccess.test.tsx src/components/cmd/memberAccessGroupModel.test.ts src/components/cmd/MemberRoleReceipt.test.ts src/pages/announcements/SelectedAnnouncementButton.test.tsx src/pages/a2/nations/rosterModel.test.ts src/components/cmd/contextualNationActions.test.ts }
elseif ($Walkthrough -eq "checked-actions") { node.exe lab/checkedActionsWalkthrough.mjs }
elseif ($Walkthrough -eq "grant-request-tests") { npm.cmd exec -- vitest run src/pages/grant_requests/requestModel.test.ts src/appRoutes.test.ts }
elseif ($Walkthrough -eq "settings-tests") { npm.cmd exec -- vitest run src/pages/settings/applicantMailSettings.test.ts src/pages/settings/applicantMailDialog.test.tsx src/pages/settings/settingsDomain.test.ts src/pages/settings/settingsMarkup.test.tsx src/pages/settings/components/SettingsValidationDialog.test.tsx; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm.cmd exec -- eslint src/pages/settings/applicantMailSettings.ts src/pages/settings/applicantMailSettings.test.ts src/pages/settings/applicantMailDialog.test.tsx src/pages/settings/components/SettingRow.tsx src/pages/settings/components/SettingEditDialog.tsx src/pages/settings/index.tsx src/pages/settings/useGuildSettingDialogs.tsx --max-warnings 0 --quiet }
elseif ($Walkthrough -eq "audit-tests") { npm.cmd exec -- vitest run src/components/cmd/auditPresentation.test.ts src/pages/guild_member/MemberOverview.test.tsx src/components/cmd/contextualNationActions.test.ts }
elseif ($Walkthrough -eq "blockade-tests") { npm.cmd exec -- vitest run src/pages/war_finder/blockadeResult.test.ts src/pages/war_finder/BlockadeFinderResult.test.tsx src/components/cmd/contextualNationActions.test.ts src/pages/war/index.test.tsx }
elseif ($Walkthrough -eq "tax-time-tests") { npm.cmd exec -- vitest run src/pages/tax_expenses/taxExpensesState.test.ts src/pages/tax_expenses/taxTimeSeries.test.ts src/pages/tax_expenses/currentTaxBrackets.test.ts src/pages/tax_expenses/RequiredTaxRatesButton.test.tsx src/appRoutes.test.ts }
elseif ($Walkthrough -eq "interview-tests") { npm.cmd exec -- vitest run src/components/cmd/InterviewActions.test.ts src/components/cmd/contextualNationActions.test.ts src/components/cmd/CommandDialogForm.test.tsx }
elseif ($Walkthrough -eq "war-cost-tests") { npm.cmd exec -- vitest run src/pages/a2/alliance/warCostResult.test.ts src/pages/a2/alliance/allianceWars.test.ts }
elseif ($Walkthrough -eq "treaty-tests") { npm.cmd exec -- vitest run src/pages/a2/alliance/allianceTreaties.test.ts }
elseif ($Walkthrough -eq "menu-tests") { npm.cmd exec -- vitest run src/components/ui/dropdown-menu.test.tsx src/components/ui/dropdown-action-button.test.tsx src/components/layout/GuildContextBar.test.tsx src/components/layout/navbar.test.tsx src/pages/custom_table/TableWithExports.test.tsx src/pages/records/index.test.tsx src/pages/rankings/rankingRoutes.test.tsx src/pages/coalitions/menu.test.tsx }
elseif ($Walkthrough -eq "coalition-policy-tests") { npm.cmd exec -- vitest run src/pages/coalitions/coalitionsDomain.test.ts src/pages/coalitions/menu.test.tsx src/pages/war_finder/WarFinderResults.test.tsx src/pages/war_finder/FinderNationInspect.test.tsx src/pages/guild_member/OwnWars.test.tsx }
elseif ($Walkthrough -eq "coalitions") { node.exe lab/coalitionsWalkthrough.mjs }
elseif ($Walkthrough -eq "coalition-policy") { node.exe lab/coalitionsWalkthrough.mjs --policy-only }
elseif ($Walkthrough -eq "alliance-directory-tests") { npm.cmd exec -- vitest run src/lib/allianceComparisonRoute.test.ts src/pages/a2/alliances/allianceDirectoryModel.test.ts src/pages/graphs/AnalysisQueryActions.test.ts src/pages/custom_table/InMemoryDataTable.test.tsx src/pages/rankings/rankingRoutes.test.tsx }
elseif ($Walkthrough -eq "profile-comparison") { node.exe lab/profileComparison.mjs }
elseif ($Walkthrough -eq "alliance-directory") { node.exe lab/allianceDirectory.mjs }
elseif ($Walkthrough -eq "alliance-metric-tests") { npm.cmd exec -- vitest run src/pages/a2/alliance/AllianceMetricOverview.test.ts src/pages/custom_table/GridCell.test.tsx src/components/ui/shared-inspection.test.tsx src/pages/graphs/AnalysisQueryActions.test.ts src/pages/rankings/rankingRoutes.test.tsx }
elseif ($Walkthrough -eq "core06-results") { node.exe lab/core06ResultCheck.mjs }
elseif ($Walkthrough -eq "core06-result-tests") { npm.cmd exec -- vitest run src/components/ui/MarkupRenderer.test.tsx src/components/cmd/cityBuildResults.test.ts src/components/cmd/personalEconomyResults.test.ts src/components/cmd/nationRevenueResult.test.ts }
elseif ($Walkthrough -eq "chart") { node.exe lab/data03Walkthrough.mjs --chart-only }
elseif ($Walkthrough -eq "ranking") { node.exe lab/data03Walkthrough.mjs --ranking-only }
elseif ($Walkthrough -eq "alliance-period") { node.exe lab/alliancePeriodWalkthrough.mjs }
elseif ($Walkthrough -eq "alliance-tier") { node.exe lab/allianceTierWalkthrough.mjs }
elseif ($Walkthrough -eq "alliance-period-tests") { npm.cmd exec -- vitest run src/lib/layouts/tabs/dbAlliance.test.ts src/pages/custom_table/legacyTableAdapter.test.ts src/pages/custom_table/ColumnEditor.test.tsx }
elseif ($Walkthrough) { node.exe lab/browser.mjs "--$Walkthrough-check" }
elseif ($RosterCheck) { npm.cmd run lab -- --roster-check }
elseif ($AdapterCheck) { npm.cmd run lab:check -- --adapter-check }
elseif ($CommandCheck) { npm.cmd run lab:check -- --command-check }
elseif ($Check) { npm.cmd run lab:check } else { npm.cmd run lab }
exit $LASTEXITCODE
