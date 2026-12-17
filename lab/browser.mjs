import { resolveConfig } from 'vite';
import { startLabServer } from './server.mjs';
import { chromium } from 'playwright';
import { unpack } from 'msgpackr';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { checkCommandAdapter } from './commandAdapter.mjs';
import { checkHome } from './homeWalkthrough.mjs';
const homeCheckOnly = process.argv.includes('--home-check');
import { checkNation } from './nationWalkthrough.mjs';
import { checkGrowth } from './growthWalkthrough.mjs';
const growthCheckOnly = process.argv.includes('--growth-check');
const nationCheckOnly = process.argv.includes('--nation-check');
import { checkData02 } from './data02Walkthrough.mjs';
const data02MouseCheck = process.argv.includes('--data02-mouse-check');
const data02CheckOnly = data02MouseCheck || process.argv.includes('--data02-check');
import { checkData02Semantics } from './data02SemanticWalkthrough.mjs';
const data02SemanticTouch = process.argv.includes('--data02-semantic-touch-check');
const data02SemanticCheck = data02SemanticTouch || process.argv.includes('--data02-semantic-check');
import { checkMemberOverview } from './memberOverview.mjs';
const memberCheckOnly = process.argv.includes('--member-check');
import { checkAssignmentSheets } from './assignmentSheetsWalkthrough.mjs';
const assignmentCheckOnly = process.argv.includes('--assignment-sheets-check');
import { checkCommandLifecycle } from './commandLifecycle.mjs';
import { checkBankLifecycle, checkNarrowBank } from './bankLifecycle.mjs';
import { checkSessionScope } from './sessionScope.mjs';
import { checkAuthReturn } from './authReturnWalkthrough.mjs';
const authCheckOnly = process.argv.includes('--auth-check');
import { checkOwnWars } from './ownWars.mjs';
import { checkPersonalAlerts } from './personalAlertsWalkthrough.mjs';
import { checkPersonalPreferences } from './personalPreferencesWalkthrough.mjs';
const preferenceTouch = process.argv.includes('--personal-preferences-touch-check');
const preferenceCheck = preferenceTouch || process.argv.includes('--personal-preferences-check');
if (preferenceCheck) process.env.LC_LAB_PERSONAL_PREFERENCES = '1';
const personalAlertsTouch = process.argv.includes('--personal-alerts-touch-check');
const personalAlertsCheck = personalAlertsTouch || process.argv.includes('--personal-alerts-check');
import { checkAllianceWars } from './allianceWars.mjs';
const allianceWarsCheckOnly = process.argv.includes('--alliance-wars-check');
import { checkWarCost } from './warCostWalkthrough.mjs';
const warCostCheckOnly = process.argv.includes('--war-cost-check');
import { checkTreaties } from './treatiesWalkthrough.mjs';
const treatyCheckOnly = process.argv.includes('--treaties-check');

import { checkAnnouncements, checkAnnouncementPublish } from './announcementLifecycle.mjs';

import { checkFinder } from './finderWalkthrough.mjs';
const finderCheckOnly = process.argv.includes('--finder-check');
import { checkBlockade } from './blockadeWalkthrough.mjs';
const blockadeCheckOnly = process.argv.includes('--blockade-check');
import { checkAudit, checkRoster } from './roster.mjs';
import { checkReadiness } from './readinessWalkthrough.mjs';
const readinessCheckOnly = process.argv.includes('--readiness-check');
import { checkInterviews } from './interviewsWalkthrough.mjs';
const interviewCheckOnly = process.argv.includes('--interview-check');
import { checkMemberTransfer } from "./memberTransfer.mjs";
import { checkMemberHold } from "./memberHoldWalkthrough.mjs";
const memberHoldTouchCheck = process.argv.includes("--member-hold-touch-check");
const memberHoldCheckOnly = process.argv.includes("--member-hold-check") || memberHoldTouchCheck;
const memberTransferCheckOnly = process.argv.includes("--member-transfer-check");
import { checkBulkTransfer } from "./bulkTransfer.mjs";
const bulkTransferTouchCheckOnly = process.argv.includes("--bulk-transfer-touch-check");
const bulkTransferCheckOnly = bulkTransferTouchCheckOnly || process.argv.includes("--bulk-transfer-check");
import { checkSettings } from './settingsWalkthrough.mjs';
const settingsCheckOnly = process.argv.includes('--settings-check') || process.env.LAB_SETTINGS_CHECK === '1';
const rosterCheckOnly = process.argv.includes('--roster-check');
const auditCheckOnly = process.argv.includes('--audit-check');
const commandCheckOnly = process.argv.includes('--command-check');
import { checkRecords } from "./recordsWalkthrough.mjs";
const recordsTouchCheck = process.argv.includes("--records-touch-check");
const recordsCheck = recordsTouchCheck || process.argv.includes("--records-check");
const bankMouseCheckOnly = process.argv.includes('--bank-mouse-check');
const bankCheckOnly = bankMouseCheckOnly || process.argv.includes('--bank-check') || process.env.LAB_BANK_CHECK === '1';
const scopeCheckOnly = process.argv.includes('--scope-check');
const adapterCheckOnly = process.argv.includes('--adapter-check');
const ownWarCheckOnly = process.argv.includes('--own-war-check');
const warCheckOnly = ownWarCheckOnly || process.argv.includes('--war-check');
const commsCheckOnly = process.argv.includes('--comms-check') || process.env.LAB_COMMS_CHECK === '1';
const inspectionCheck = process.env.LAB_INSPECTION_CHECK;
import { checkInspection } from './inspectionWalkthrough.mjs';
import { checkCityBuilds, checkBuildPolicy } from './cityBuildWalkthrough.mjs';
const buildPolicyTouch = process.argv.includes('--build-policy-touch-check');
const buildPolicyCheck = buildPolicyTouch || process.argv.includes('--build-policy-check');
const cityBuildMouseCheckOnly = process.argv.includes('--city-build-mouse-check');
const cityBuildCheckOnly = process.argv.includes('--city-build-check') || cityBuildMouseCheckOnly;
import { checkTaxExpenses } from './taxWalkthrough.mjs';
import { checkTaxTime } from './taxTimeWalkthrough.mjs';
const taxTimeTouch = process.argv.includes('--tax-time-touch-check');
const taxTimeCheck = taxTimeTouch || process.argv.includes('--tax-time-check');
const taxTouchCheckOnly = process.argv.includes('--tax-touch-check');
const taxCheckOnly = taxTouchCheckOnly || process.argv.includes('--tax-check');
import { checkMarket } from "./marketWalkthrough.mjs";
import { checkBankAlerts } from "./bankAlertsWalkthrough.mjs";
const bankAlertsTouchCheckOnly = process.argv.includes("--bank-alerts-touch-check");
const bankAlertsCheckOnly = bankAlertsTouchCheckOnly || process.argv.includes("--bank-alerts-check");
const marketTouchCheckOnly = process.argv.includes("--market-touch-check");
const marketCheckOnly = marketTouchCheckOnly || process.argv.includes("--market-check");
import { checkGrantRequests } from "./grantRequestsWalkthrough.mjs";
const grantRequestsTouch = process.argv.includes("--grant-requests-touch-check");
const grantRequestsCheck = grantRequestsTouch || process.argv.includes("--grant-requests-check");
import { checkGrantManagement } from "./grantManagementWalkthrough.mjs";
const grantManagementTouch = process.argv.includes("--grant-management-touch-check");
const grantManagementCheck = grantManagementTouch || process.argv.includes("--grant-management-check");
if (grantManagementCheck) process.env.LC_LAB_GRANT_MANAGEMENT = "1";
import { checkPersonalEconomy } from "./personalEconomyWalkthrough.mjs";
const economyTouchCheckOnly = process.argv.includes("--personal-economy-touch-check");
const economyCheckOnly = economyTouchCheckOnly || process.argv.includes("--personal-economy-check");
import { checkNationRevenue } from "./nationRevenueWalkthrough.mjs";
const revenueTouchCheckOnly = process.argv.includes("--nation-revenue-touch-check");
const revenueCheckOnly = revenueTouchCheckOnly || process.argv.includes("--nation-revenue-check");
const focusedCheck = recordsCheck || memberHoldCheckOnly || grantRequestsCheck || buildPolicyCheck || grantManagementCheck || warCostCheckOnly || blockadeCheckOnly || preferenceCheck || personalAlertsCheck || treatyCheckOnly || assignmentCheckOnly || readinessCheckOnly || bankAlertsCheckOnly || interviewCheckOnly || taxTimeCheck || revenueCheckOnly || bulkTransferCheckOnly || growthCheckOnly || memberTransferCheckOnly || economyCheckOnly || marketCheckOnly || taxCheckOnly || cityBuildCheckOnly || nationCheckOnly || finderCheckOnly || authCheckOnly || allianceWarsCheckOnly || memberCheckOnly || data02CheckOnly || data02SemanticCheck || settingsCheckOnly || !!inspectionCheck || homeCheckOnly || commsCheckOnly || warCheckOnly || adapterCheckOnly || commandCheckOnly || scopeCheckOnly || bankCheckOnly || rosterCheckOnly || auditCheckOnly;
const check = focusedCheck || process.argv.includes('--check');
if (!focusedCheck && process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Unknown lab walkthrough argument');
const runDir = join('test-results', `lab-${new Date().toISOString().replace(/[:.]/g,'-')}-${process.pid}`);
if (check) {
    const main = await resolveConfig({ mode: 'main', logLevel: 'silent' }, 'build');
    assert.ok(!main.plugins.some(plugin => plugin.name === 'isolated-locutus-lab'));
    assert.equal(main.define['process.env.API_URL'], JSON.stringify('https://api.locutus.link/api/'));
    await assert.rejects(() => resolveConfig({ mode: 'lab', logLevel: 'silent' }, 'build'), /development-only/);
    console.log('PASS ordinary main config unchanged; lab build rejected');
}
// Focused and full headless runs use independent servers without watch/HMR.
const lab = await startLabServer({ watch: !check });
const { port, origin } = lab;
let browser;
let page;
try {
    // No existing browser profile, extensions, credentials or service workers. DNS is denied as a second layer.
    browser = await chromium.launch({ headless: check, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: recordsTouchCheck || memberHoldTouchCheck || grantRequestsTouch || buildPolicyTouch || grantManagementTouch || warCostCheckOnly || preferenceTouch || bankAlertsTouchCheckOnly || personalAlertsTouch || taxTimeTouch || revenueTouchCheckOnly || bulkTransferTouchCheckOnly || growthCheckOnly || economyTouchCheckOnly || marketTouchCheckOnly || taxTouchCheckOnly || (cityBuildCheckOnly && !cityBuildMouseCheckOnly) || nationCheckOnly || authCheckOnly || allianceWarsCheckOnly || memberCheckOnly || (data02CheckOnly && !data02MouseCheck) || data02SemanticTouch || (settingsCheckOnly && process.env.LAB_SETTINGS_MOUSE !== '1') || (bankCheckOnly && !bankMouseCheckOnly) || inspectionCheck === 'touch' || homeCheckOnly || adapterCheckOnly || commandCheckOnly || commsCheckOnly || rosterCheckOnly || auditCheckOnly || ownWarCheckOnly, serviceWorkers: 'block' });
    const blocked = new Set();
    await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        blocked.add(url.origin); console.warn(`[lab] blocked external request to ${url.origin}`); return route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*', route => {
        if (route.url().startsWith(`ws://127.0.0.1:${port}/`)) route.connectToServer();
        else { blocked.add(new URL(route.url()).origin); route.close(); }
    });
    page = await context.newPage();
    if (check) {
        const seenConsole = new Set();
        page.on('console', msg => { const detail = msg.text().slice(0, 350); if (msg.type() === 'error' && !seenConsole.has(detail)) { seenConsole.add(detail); console.warn('[browser]', detail); } });
        page.on('response', response => { if (response.status() >= 400) console.warn('[http]', response.status(), response.url().slice(0, 180)); });
    }
    await page.goto(`${origin}/__lab`);
    if (!check) {
        console.log('Choose a profile in the opened browser. Close the window to stop the lab.');
        await new Promise(resolve => browser.on('disconnected', resolve));
    } else {
        await mkdir(runDir, { recursive: true });
        page.setDefaultTimeout(30000);
        page.on('pageerror', error => console.error('[page error]', error.message));
        const shot = async name => { await page.screenshot({ path: join(runDir, `${name}.png`), fullPage: false }); };
        const go = async hash => { await page.goto(`${origin}/#${hash}`); };
        const visible = async (locator) => { await locator.first().waitFor({ state: 'visible' }); };
        const api = async (name, args = {}) => {
            const response = await context.request.post(`${origin}/api/${name}`, { form: args, headers: { Accept: 'application/msgpack' } });
            assert.equal(response.status(), 200); return unpack(await response.body());
        };
        const batch = async (queries) => (await api('query', { queries: JSON.stringify(queries) })).results;
        const reset = async profile => {
            await page.goto(`${origin}/__lab`);
            await page.getByRole('button', { name: profile === 'member' ? /Mira/ : /Rowan/ }).click();
            await page.getByRole('heading', { name: 'Locutus', exact: true }).first().waitFor({ state: 'visible', timeout: Number(process.env.LC_LAB_STARTUP_TIMEOUT_MS ?? 30000) });
            await visible(page.getByText('Copper Coast | Alliance', { exact: true }));
        };
        if (grantRequestsCheck) {
            await checkGrantRequests({ page, reset, visible, shot, touch: grantRequestsTouch });
            console.log(`Grant request captures: ${runDir}`);
        } else if (grantManagementCheck) {
            await checkGrantManagement({page, reset, visible, shot, touch: grantManagementTouch});
            console.log(`Grant template management captures: ${runDir}`);
        } else if (treatyCheckOnly) {
            await checkTreaties({ page, reset, visible, shot });
            console.log(`Treaty captures: ${runDir}`);
        } else if (assignmentCheckOnly) {
            await checkAssignmentSheets({ page, reset, visible, shot, go });
            console.log(`Assignment sheet captures: ${runDir}`);
        } else if (growthCheckOnly) {
            await checkGrowth({ page, context, reset, visible, shot });
            console.log(`Growth captures: ${runDir}`);
        } else if (revenueCheckOnly) {
            await checkNationRevenue({ page, reset, visible, shot, touch: revenueTouchCheckOnly, go });
            console.log(`Nation revenue captures: ${runDir}`);
        } else if (economyCheckOnly) {
            await checkPersonalEconomy({ page, reset, visible, shot, touch: economyTouchCheckOnly });
            console.log(`Personal economy captures: ${runDir}`);
        } else if (bankAlertsCheckOnly) {
            await checkBankAlerts({page, reset, visible, shot, go});
            console.log(`Bank alert captures: ${runDir}`);
        } else if (marketCheckOnly) {
            await checkMarket({ page, reset, visible, shot });
            console.log(`Market captures: ${runDir}`);
        } else if (taxTimeCheck) {
            await checkTaxTime({ page, reset, visible, shot });
            console.log(`Tax time captures: ${runDir}`);
        } else if (taxCheckOnly) {
            await checkTaxExpenses({ page, reset, visible, shot, api, touch: taxTouchCheckOnly });
            console.log(`Tax expenses captures: ${runDir}`);
        } else if (buildPolicyCheck) {
            await checkBuildPolicy({ page, reset, visible, shot, touch: buildPolicyTouch });
            console.log(`Build policy captures: ${runDir}`);
        } else if (cityBuildCheckOnly) {
            await checkCityBuilds({ page, reset, visible, shot, touch: !cityBuildMouseCheckOnly });
            console.log(`City build captures: ${runDir}`);
        } else if (nationCheckOnly) {
            await reset('officer');
            await checkNation({ page, context, origin, visible, shot });
            console.log(`Nation captures: ${runDir}`);
        } else if (memberCheckOnly) {
            await checkMemberOverview({ page, origin, reset, go, visible, shot, api });
            console.log(`Member overview captures: ${runDir}`);
        } else if (data02SemanticCheck) {
            await reset('member');
            await checkData02Semantics({ page, go, visible, shot, touch: data02SemanticTouch });
            console.log(`DATA-02 semantic captures: ${runDir}`);
        } else if (data02CheckOnly) {
            await reset('member');
            await checkData02({ page, go, visible, shot, api });
            console.log(`DATA-02 captures: ${runDir}`);
        } else if (settingsCheckOnly) {
            await checkSettings({ page, reset, visible, api, shot });
            console.log(`Settings captures: ${runDir}`);
        } else if (inspectionCheck) {
            await reset('member');
            await checkInspection({ page, context, origin, shot, touch: inspectionCheck === 'touch' });
            console.log(`Inspection captures: ${runDir}`);
        } else if (homeCheckOnly) {
            await checkHome({ page, origin, reset, visible, shot });
            console.log(`Home captures: ${runDir}`);
        } else if (commsCheckOnly) {
            await reset('member');
            await go('/guild_member');
            await checkAnnouncements({ page, go, visible, api, shot });
            await checkAnnouncementPublish({ page, go, reset, visible, api, shot });
            console.log(`Announcement captures: ${runDir}`);
        } else if (blockadeCheckOnly) {
            await checkBlockade({ page, go, reset, visible, shot });
            console.log(`Blockade captures: ${runDir}`);
        } else if (finderCheckOnly) {
            await reset('member');
            await checkFinder({ page, go, visible, shot });
            console.log(`Finder captures: ${runDir}`);
        } else if (bulkTransferCheckOnly) {
            await checkBulkTransfer({ page, context, reset, go, visible, shot, api, touch: bulkTransferTouchCheckOnly });
            console.log(`Bulk transfer captures: ${runDir}`);
        } else if (memberHoldCheckOnly) {
            await reset('officer');
            await checkMemberHold({page, visible, shot, api});
            console.log(`Member hold captures: ${runDir}`);
        } else if (memberTransferCheckOnly) {
            await reset("officer");
            await checkMemberTransfer({ page, visible, shot, api, reset });
            console.log(`Member transfer captures: ${runDir}`);
        } else if (interviewCheckOnly) {
            await checkInterviews({ page, reset, visible, shot });
            console.log(`Interview captures: ${runDir}`);
        } else if (readinessCheckOnly) {
            await checkReadiness({ page, reset, visible, shot });
            console.log(`Readiness captures: ${runDir}`);
        } else if (auditCheckOnly) {
            await reset('officer');
            await checkAudit({ page, visible, shot });
            console.log(`Audit captures: ${runDir}`);
        } else if (rosterCheckOnly) {
            await reset('officer');
            await checkRoster({ page, visible, shot });
            console.log(`Roster captures: ${runDir}`);
        } else if (warCostCheckOnly) {
            await checkWarCost({ page, go, reset, visible, shot });
            console.log(`War cost captures: ${runDir}`);
        } else if (allianceWarsCheckOnly) {
            await reset('officer');
            await checkAllianceWars({ page, go, visible, shot });
            console.log(`Alliance war captures: ${runDir}`);
        } else if (preferenceCheck) {
            await reset('member');
            await checkPersonalPreferences({ page, visible, shot, touch: preferenceTouch });
            console.log(`Personal preferences captures: ${runDir}`);
        } else if (personalAlertsCheck) {
            await reset('member');
            const entry = page.getByRole('link', {name: 'Member Overview', exact: true}).first();
            if (!(await entry.isVisible())) await page.getByRole('button', {name: 'Member', exact: true}).click();
            await entry.click();
            await checkPersonalAlerts({ page, visible, shot });
            await reset('officer');
            await go('/guild_member');
            await visible(page.getByText('You currently have no wars', {exact:true}));
            await page.getByRole('button', {name:'Beige reminders',exact:true}).click();
            await visible(page.getByRole('dialog', {name:'My beige reminders'}).getByText('No beige reminders set.', {exact:true}));
            console.log(`Personal alert captures: ${runDir}`);
        } else if (warCheckOnly) {
            await reset('member');
            const memberOverview = page.getByRole('link', {name: 'Member Overview', exact: true}).first();
            if (!(await memberOverview.isVisible())) await page.getByRole('button', {name: 'Member', exact: true}).click();
            await memberOverview.click();
            await checkOwnWars({ page, visible, shot });
            if (!ownWarCheckOnly) {
                await go('/raid');
                await page.getByRole('button', {name:'Show details for Slate Haven',exact:true}).click();
                await page.getByRole('button', {name:'Estimate attack on Slate Haven',exact:true}).click();
                const finderEstimate = page.getByRole('dialog', {name:'Estimate an attack'});
                await visible(finderEstimate.getByText(/Alder Reach attacks Slate Haven/));
                assert.equal(await finderEstimate.getByRole('button',{name:'Run estimate'}).isDisabled(), true);
                await finderEstimate.getByLabel('War type').selectOption('RAID');
                await finderEstimate.getByRole('button',{name:'Run estimate'}).click();
                await visible(finderEstimate.getByText(/Immense triumph: 100%/));
                await shot('02h-finder-estimate');
            }
            await reset('officer');
            await go('/guild_member');
            await visible(page.getByText('You currently have no wars', {exact:true}));
            await page.getByRole('button',{name:'My military & wars'}).click();
            await page.getByRole('button',{name:'Est. daily buys'}).click();
            await visible(page.getByText('Est. buys left', {exact:true}));
            await shot('02i-quiet-recruitment');
            console.log(`War captures: ${runDir}`);
        } else if (adapterCheckOnly) {
            // Enter through the current signed-in Home, not the removed splash screen.
            await page.goto(`${origin}/__lab`);
            await page.getByRole('button', { name: /Mira/ }).click();
            await page.waitForURL('**/#/home');
            await checkCommandAdapter({ page, context, origin, go, visible, shot });
            console.log(`Adapter captures: ${runDir}`);
        } else if (recordsCheck) {
            await checkRecords({page, reset, visible, shot, touch: recordsTouchCheck, origin});
            console.log(`Records captures: ${runDir}`);
        } else if (bankCheckOnly) {
            await reset('member');
            await checkBankLifecycle({ page, go, visible, api, shot });
            await reset('officer');
            await page.setViewportSize({width:390,height:844});
            await go('/guild_member');
            await checkNarrowBank({ page, visible, shot });
            console.log(`Bank captures: ${runDir}`);
        } else if (authCheckOnly) {
            await reset('member');
            await checkAuthReturn({ page, go, visible, api, shot });
            console.log(`Auth return captures: ${runDir}`);
        } else if (scopeCheckOnly) {
            await reset('member');
            await checkSessionScope({ page, go, visible, api, shot });
            console.log(`Scope captures: ${runDir}`);
        } else if (commandCheckOnly) {
            await checkCommandLifecycle({ page, go, reset, visible, api, shot });
            console.log(`Command captures: ${runDir}`);
        } else {
        await reset('member');
        // An absent font can make document.fonts.check() return true; load must
        // resolve to registered, successfully loaded faces for every weight.
        const fonts = await page.evaluate(async () => {
            const weights = [300, 400, 500, 600, 700];
            const faces = await Promise.all(weights.map(async weight => {
                const loaded = await document.fonts.load(weight + ' 16px "Chakra Petch"', 'Locutus');
                return loaded.length > 0 && loaded.every(face => face.status === 'loaded');
            }));
            return { faces, family: getComputedStyle(document.body).fontFamily };
        });
        assert.ok(fonts.faces.every(Boolean), 'Chakra Petch must load all five local weights');
        assert.match(fonts.family, /Chakra Petch/);
        await page.waitForFunction(() => {
            const logo = document.querySelector('footer img');
            return logo?.complete && logo.naturalWidth > 0;
        });
        console.log('PASS local Chakra Petch weights and footer logo');
        await shot('01-home');
        const initial = await batch([['session',{}],['unread_count',{}],['no_such_endpoint',{}],['balance',{}]]);
        assert.equal(initial[0].nation, 92001); assert.equal(initial[1].value, 3); assert.match(initial[2].error, /not implemented/); assert.equal(initial[3].total[0], 12850000);
        assert.equal(initial[3].breakdown.DEPOSIT[0] + initial[3].breakdown.TAX[0], initial[3].total[0]);
        assert.equal(initial[3].include_grants,false); assert.ok(initial[3].breakdown.GRANT[0] < 0);
        assert.match((await api('balance',{nation:'92002'})).error,/only view your own balance/);
        console.log('PASS ordered batch, unknown operation, related session and deposit/tax/grant ledger');
        const raids = await api('raid');
        const ids = raids.targets.map(n=>n.id);
        assert.ok(ids.includes(92013), 'current 2.50 range must not be cut off at old 1.75 range');
        assert.ok(raids.targets.find(n=>n.id===92013).score/raids.self.score > 1.75);
        assert.ok(ids.includes(92005) && ids.includes(92006));
        for (const id of [92004,92009,92010,92011,92012]) assert.ok(!ids.includes(id), 'default excluded nation ' + id);
        assert.ok(raids.targets.every(n=>n.expected===n.actual && n.strength===0));
        assert.equal(raids.self.strength,1);
        assert.ok((await api('raid',{nations:'*'})).targets.some(n=>n.id===92009));
        assert.ok((await api('raid',{nations:'*',beige_turns:'24'})).targets.some(n=>n.id===92010));
        assert.ok(!(await api('raid',{nations:'*',beige_turns:'12'})).targets.some(n=>n.id===92010));
        assert.ok((await api('raid',{nations:'*',vm_turns:'24'})).targets.some(n=>n.id===92011));
        const groundArgs={nations:'#tankpct<0.2,#soldierpct<0.4,*',weak_ground:'true',time_inactive:'0d'};
        const ground=await api('raid',groundArgs);
        assert.ok(!ground.targets.some(n=>n.id===92003));
        const net=ground.targets.find(n=>n.id===92014); assert.ok(net && net.actual>net.expected);
        assert.ok((await api('raid',{...groundArgs,ignore_dnr:'true'})).targets.some(n=>n.id===92003));
        assert.equal((await api('raid',{num_results:'1'})).targets.length,1);
        assert.match((await api('raid',{nations:'#arbitrary'})).error,/unsupported raid selector/);
        // The same DTO fields mean different things for each finder endpoint.
        // Explicit representative scores, currency estimates, login chances, hit counts,
        // protection, already-fighting and occupied slots are tested without live calls.
        const priorityTargets=await api('war',{nations:'~enemies,#fighting(~allies),#getStrongestEnemy()>0.66',onlyPriority:'true',onlyEasy:'true'});
        assert.deepEqual(priorityTargets.targets.map(n=>n.id),[92015]);
        assert.equal(priorityTargets.targets[0].expected,760);
        assert.equal(priorityTargets.targets[0].actual,7600000);
        assert.equal(priorityTargets.targets[0].strength,82);
        const enemyTargets=await api('war',{nations:'~enemies',onlyEasy:'true'});
        assert.deepEqual(enemyTargets.targets.map(n=>n.id),[92018,92015]);
        const beigeEnemies=await api('war',{nations:'~enemies,#color=beige',onlyEasy:'true'});
        assert.deepEqual(beigeEnemies.targets.map(n=>[n.id,n.expected,n.beige_turns]),[[92016,6,6]]);
        const otherActor=await api('war',{nation:'92003',nations:'~enemies',onlyEasy:'true',numResults:'1'});
        assert.equal(otherActor.self.id,92003); assert.equal(otherActor.targets.length,1);
        assert.match((await api('war',{nations:'#arbitrary'})).error,/unsupported finder selector/);
        const damageArgs={nations:'~enemies',includeInactives:'true',includeApps:'true'};
        const damage=await api('damage',damageArgs);
        assert.ok(damage.targets.every(n=>n.expected===n.actual));
        assert.equal(damage.targets[0].id,92009);
        assert.ok(!damage.targets.some(n=>n.id===92017||n.id===92016||n.id===92007));
        const maxCity=await api('damage',{...damageArgs,targetCityMax:'true'});
        assert.equal(maxCity.targets[0].id,92015); assert.equal(maxCity.targets[0].expected,2490);
        assert.equal(maxCity.targets[0].actual,1400000); assert.equal(maxCity.targets[0].strength,1.3);
        const missingDamage=maxCity.targets.find(n=>n.id===92007);
        assert.ok(missingDamage && missingDamage.expected===missingDamage.actual,'alternate rank can be fallback, not currency');
        assert.match((await api('damage',{targetCityMax:'true',targetMeanInfra:'true'})).error,/only one targeting option/);
        assert.ok((await api('damage',{...damageArgs,includeBeige:'true'})).targets.some(n=>n.id===92016));
        const lowRisk=await api('unprotected',{nations:'*',maxRelativeCounterStrength:'.1'});
        assert.ok(lowRisk.targets.length>0);
        assert.ok(lowRisk.targets.every(n=>n.strength<=10 && n.expected===n.actual));
        assert.ok(!lowRisk.targets.some(n=>n.id===92010||n.id===92011||n.id===92017));
        assert.match((await api('unprotected',{ignoreODP:'true'})).error,/includeAllies is false/);
        console.log('PASS finder intent metric shapes, protected/full slots, rank ordering, actor and supported options');
        const wars=await api('my_wars'); assert.equal(wars.me.id,92001);
        assert.equal(wars.me.off,wars.offensives.length); assert.equal(wars.me.def,wars.defensives.length);
        assert.equal(wars.offensives[0].target.id,92004); assert.equal(wars.defensives[0].target.id,92007);
        assert.equal(wars.defensives[0].ac,-1); assert.equal(wars.offensives[0].ac,1);
        assert.equal(wars.soldier_cap,135000); assert.equal(wars.isFightingActives,true);
        assert.equal((await api('my_audits')).values[0].audit,'BUY_SPIES');
        console.log('PASS actual-shape raid eligibility, protection, gross/net and war/audit relationships');
        // Real page reads, then actual endpoint mutation from a real form (not API-only proof).
        await page.getByRole('link', {name: 'Member Overview', exact: true}).first().click();
        await visible(page.getByText('3 unread messages', { exact: true }));
        await visible(page.getByRole('heading', { name: 'Deposit balance', exact: true }));
        await visible(page.getByText('Buy spies', { exact: true }));
        await visible(page.getByText('· 20 spies', { exact: true }));
        await visible(page.getByText(/2\s+Active Wars/));
        await shot('02-member');
        await checkOwnWars({ page, visible, shot });
        await checkAnnouncements({ page, go, visible, api, shot });
        await checkBankLifecycle({ page, go, visible, api, shot });
        await checkCommandAdapter({ page, context, origin, go, visible, shot });
        await checkSessionScope({ page, go, visible, api, shot });
        assert.equal((await api('session')).nation, 92002); assert.equal((await api('balance')).total[0], 35200000);
        assert.equal((await api('unread_count')).value, 3);
        assert.equal((await api('balance',{nation:'92001'})).id, 92001);
        const officerWars=await api('my_wars');
        assert.equal(officerWars.me.id,92002, 'quiet authenticated officer must not inherit the active member wars');
        assert.deepEqual(officerWars.offensives,[]);
        assert.deepEqual(officerWars.defensives,[]);
        assert.equal(officerWars.isFightingActives,false);
        assert.equal((await api('my_audits')).values.length,0);
        await page.setViewportSize({width:390,height:844});
        await go('/guild_member'); await visible(page.getByRole('heading', { name: 'Deposit balance', exact: true }));
        await visible(page.getByText('You currently have no wars', { exact: true }));
        await visible(page.getByRole('link', { name: 'Find raid targets', exact: true }));
        await shot('10-narrow-member');
        await checkNarrowBank({ page, visible, shot });
        await go('/announcements'); await visible(page.getByText('December city grants', { exact: true }));
        await shot('11-narrow-announcements');
        await go('/command/me'); await page.getByRole('button', { name: /^Run \(/ }).click();
        await visible(page.locator('.embedTitle').getByText('Northglass',{exact:true})); await visible(page.getByText('Attack Range',{exact:true})); await shot('12-narrow-command');
        await page.getByRole('button',{name:'Audit',exact:true}).scrollIntoViewIfNeeded(); await shot('12b-narrow-command-actions');
        // Prove explicit external fetch is blocked. CSP may reject before interception.
        const externalBlocked = await page.evaluate(async () => {
            try { await fetch('https://example.invalid/lab-probe'); return false; } catch { return true; }
        });
        assert.equal(externalBlocked,true);
        // Top-level navigation is not controlled by CSP; verify the isolated browser blocks it too.
        const probe = await context.newPage();
        await assert.rejects(() => probe.goto('https://example.invalid/lab-navigation-probe'));
        assert.ok(blocked.has('https://example.invalid'));
        await probe.close();
        assert.equal(await page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).length),0);
        console.log(`PASS identity reset, narrow app, external request denial, no service worker. Captures: ${runDir}`);
        console.log('Blocked external origins:', [...blocked].join(', ') || '(CSP prevented requests before browser interception)');
        await checkCommandLifecycle({ page, go, reset, visible, api, shot });
        }
    }
} catch (error) {
    if (check && page) {
        await mkdir(runDir, { recursive: true });
        console.error('Failure at', page.url(), (await page.locator('body').innerText().catch(()=>'' )).slice(0,1500));
        await page.screenshot({ path: join(runDir, 'failure.png') }).catch(()=>{});
    }
    throw error;
} finally {
    try { if (browser?.isConnected()) await browser.close(); }
    finally { await lab.close(); }
}
