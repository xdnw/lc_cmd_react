// DIP-01 standalone walkthrough using the shared isolated real-app lab.
// Only coalition reads/commands are supplied here; unrelated requests go to the existing lab.
import { startLabServer } from './server.mjs';
import { chromium } from 'playwright';
import { pack, unpack } from 'msgpackr';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const policyOnly = process.argv.includes('--policy-only');
const lab = await startLabServer();
const { origin, port } = lab;
const runDir = join('test-results', 'coalitions-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid);
await mkdir(runDir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
const groups = [
    { name: 'Border Watch', members: [
        { id: 77, name: 'Rose', deleted: false },
        { id: 78, name: 'Northglass', deleted: false },
        { id: 9007199254741111n, name: 'Harbor Council', deleted: false },
        { id: 79, name: 'AA:79', deleted: true },
    ] },
    { name: 'Trade Partners', members: [{ id: 88, name: 'Copper Coast', deleted: false }] },
    { name: 'DNR', members: [
        { id: 77, name: 'Rose', deleted: false },
        ...Array.from({length: 35}, (_, i) => ({id: 101 + i, name: ['Amber', 'Blue', 'Cinder', 'Dawn', 'Elm', 'Frost', 'Gold'][i % 7] + ' ' + ['Covenant', 'Union', 'Reach', 'Guard', 'League'][Math.floor(i / 7)], deleted: false})),
    ] },
];
const frame = data => { const payload = pack(data); const len = Buffer.alloc(4); len.writeUInt32BE(payload.length); return Buffer.concat([len, payload]); };
let submissions = [];
let addSubmissions = [];
let permitted = true;
let contextual = false;
let contextualDnr = 0;
let contextualNation = null;
const opponentIds = { 'Greypoint':92005,'Iron Shoals':92007,'Slate Haven':92009,'Sable Bank':92014,'Frost Rampart':92015,'Cinder Key':92016,'Locked Anchorage':92017,'Crown Inlet':92018 };
let denyExactMutation = false;
const featureValue = (name, args) => {
    if (name === 'list_coalitions') return {coalitions: groups};
    if (name === 'input_options') {
        if (args.type === 'GuildDB') return {size: 1, key_string: ['9007199254741111'], text: ['Harbor Council']};
        if (args.type === 'String[GuildCoalition]') return {size: groups.length, key_string: groups.map(group => group.name), text: groups.map(group => group.name)};
        if (args.type === 'DBAlliance') {
            const alliances = [...new Map(groups.flatMap(group => group.members).filter(member => typeof member.id === 'number' && !member.deleted).map(member => [member.id, member])).values()];
            return {size: alliances.length, key_numeric: alliances.map(member => member.id), text: alliances.map(member => member.name)};
        }
    }
    if (name === 'permission' && /^coalitions? (create|add|remove|delete|rename|generate|sheet)$/.test(args.command)) {
        return permitted ? {success: true} : {success: false, message: 'Missing FA role'};
    }
};
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
try {
    await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort('blockedbyclient');
        if (url.pathname === '/api/query') {
            const params = new URLSearchParams(route.request().postData());
            const queries = JSON.parse(params.get('queries'));
            const results = queries.map(([name,args]) => featureValue(name,args));
            const missing = queries.map((_,i) => i).filter(i => results[i] === undefined);
            if (missing.length === queries.length) return route.continue();
            if (missing.length) {
                params.set('queries', JSON.stringify(missing.map(i => queries[i])));
                const response = await route.fetch({postData: params.toString()});
                const forwarded = unpack(await response.body()).results;
                missing.forEach((index,i) => { results[index] = forwarded[i]; });
            }
            return route.fulfill({status: 200, contentType: 'application/msgpack', body: pack({results})});
        }
        if (url.pathname.startsWith('/api/')) {
            const result = featureValue(url.pathname.slice(5), Object.fromEntries(new URLSearchParams(route.request().postData())));
            if (result !== undefined) return route.fulfill({status: 200, contentType: 'application/msgpack', body: pack(result)});
        }
        if (decodeURIComponent(url.pathname).replaceAll('/', ' ') === ' sse coalition add') {
            const args = Object.fromEntries(url.searchParams);
            addSubmissions.push(args);
            if (contextual && args.coalitionName === 'Trade Partners' && args.alliances === 'AA:91002' && permitted) {
                groups.find(group => group.name === 'Trade Partners').members.push({id:91002, name:'Harbor Council', deleted:false});
                return route.fulfill({status:200, contentType:'application/x-msgpack',body:frame({success:true,content:'Added Harbor Council to Trade Partners'})});
            }
            const target = groups.find(group => group.name === 'Trade Partners');
            if (args.coalitionName !== target.name || args.alliances !== 'AA:77' || !permitted) {
                console.error('unexpected coalition add args', args);
                return route.fulfill({status:200, contentType:'application/x-msgpack', body:frame({success:false,error:'Fixture rejected unexpected target'})});
            }
            target.members.push({id:77, name:'Rose', deleted:false});
            return route.fulfill({status:200, contentType:'application/x-msgpack',body:frame({success:true,content:'Added Rose to Trade Partners'})});
        }
        if (decodeURIComponent(url.pathname).replaceAll('/', ' ') === ' sse coalition remove') {
            const args = Object.fromEntries(url.searchParams);
            submissions.push(args);
            if (contextual && args.coalitionName === 'DNR' && args.alliances === 'AA:91002' && permitted) {
                if (denyExactMutation) return route.fulfill({status:200, contentType:'application/x-msgpack',body:frame({content:'You do not have permission to set this coalition'})});
                const dnr = groups.find(group => group.name === 'DNR');
                dnr.members = dnr.members.filter(member => member.id !== 91002);
                return route.fulfill({status:200, contentType:'application/x-msgpack',body:frame({success:true,content:'Removed Harbor Council from DNR'})});
            }
            if (args.coalitionName !== 'Border Watch' || args.alliances !== 'AA:78' || !permitted) {
                return route.fulfill({status: 200, contentType: 'application/x-msgpack', body: frame({success:false, error:'Fixture rejected unexpected target'})});
            }
            groups[0].members = groups[0].members.filter(member => member.id !== 78);
            // Reorder to check that readback cannot retarget a checked/inspected group.
            groups.reverse();
            return route.fulfill({status: 200, contentType: 'application/x-msgpack', body: frame({success:true, content:'Removed Northglass from Border Watch'})});
        }
        if (contextual && decodeURIComponent(url.pathname) === '/sse/war dnr') {
            assert.deepEqual(Object.fromEntries(url.searchParams), {nation:'nation:' + opponentIds[contextualNation]});
            contextualDnr++;
            return route.fulfill({status:200, contentType:'application/x-msgpack',body:frame({content:'You CANNOT raid ' + contextualNation,success:true})});
        }
        return route.continue();
    });
    await context.routeWebSocket('**/*', route => {
        if (route.url().startsWith('ws://127.0.0.1:' + port + '/')) route.connectToServer();
        else route.close();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(18000);
    page.on('pageerror', error => console.error('[page error]', error.message));
    const shot = name => page.screenshot({path:join(runDir,name+'.png'), animations:'disabled'});
    const search = page.getByPlaceholder('Find a group or member');
    const panel = name => page.getByRole('region',{name:'Members of ' + name});
    const group = name => page.getByRole('option').filter({has: page.getByRole('button',{name:new RegExp('^'+name+'(?:\\s|$)')})}).first();
    const select = name => group(name).getByRole('button').click();
    await page.goto(origin+'/__lab');
    await page.getByRole('button',{name:/Rowan/}).click();
    await page.getByRole('heading',{name:'Locutus', exact:true}).waitFor().catch(async error => {
        await shot('entry-failure');
        console.error('Entry URL:', page.url(), 'Visible text:', (await page.locator('body').innerText()).slice(0,1600));
        throw error;
    });
    const nav = page.getByRole('link',{name:'Coalitions',exact:true}).first();
    const cdp = await context.newCDPSession(page);
    const touch = async locator => {
        await locator.scrollIntoViewIfNeeded();
        const bounds = await locator.boundingBox();
        assert.ok(bounds);
        await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2}]});
        await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    };
    if (!policyOnly) {
        if (!await nav.isVisible()) await page.getByRole('button',{name:'Server',exact:true}).click();
        await nav.click();
        await search.waitFor();
        await panel('Border Watch').waitFor();
        await shot('desktop-entry');

        // Shared menu behavior from the normal coalition entry. Navigation must
        // not invoke any of the command/copy/refresh callbacks.
        const tools = page.getByRole('button', {name:'Coalition tools'});
        await tools.focus();
        await page.keyboard.press('ArrowDown');
        const menu = page.getByRole('menu');
        const waitFocused = name => page.waitForFunction(name => document.activeElement?.textContent?.trim() === name, name);
        await waitFocused('Generate coalition…');
        await page.keyboard.press('ArrowDown');
        await waitFocused('Export sheet…');
        await page.keyboard.press('ArrowDown');
        await waitFocused('Copy shown groups…');
        assert.equal(await page.getByRole('dialog').count(), 0);
        await shot('desktop-menu');
        await page.keyboard.press('Escape');
        await menu.waitFor({state:'hidden'});
        await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'Coalition tools');
        await page.keyboard.press('ArrowDown');
        await waitFocused('Generate coalition…');
        await page.keyboard.press('ArrowDown');
        await waitFocused('Export sheet…');
        await page.keyboard.press('ArrowDown');
        await waitFocused('Copy shown groups…');
        await page.keyboard.press('Enter');
        const shown = page.getByRole('dialog').last();
        await shown.getByRole('textbox', {name:'Coalition copy preview'}).waitFor();
        assert.match(await shown.getByRole('textbox',{name:'Coalition copy preview'}).inputValue(), /AA:88/);
        assert.equal(await shown.getByRole('radio',{name:/Shown/}).getAttribute('aria-checked'), 'true');
        await shot('menu-copy-shown');
        await page.keyboard.press('Escape');
        await shown.waitFor({state:'hidden'});
        await tools.click();
        await menu.getByRole('menuitem', {name:'Export sheet…'}).click();
        await page.getByRole('dialog').last().getByText('Coalition sheet',{exact:true}).waitFor();
        await shot('menu-export-sheet');
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({state:'hidden'});
        await tools.click();
        const refresh = page.waitForResponse(response => response.url().includes('/api/') &&
            (response.url().includes('list_coalitions') || response.request().postData()?.includes('list_coalitions')));
        await menu.getByRole('menuitem',{name:'Refresh'}).click();
        await refresh;
        await menu.waitFor({state:'hidden'});
        await panel('Border Watch').waitFor();
        await page.getByRole("button",{name:"Other built-in groups",exact:true}).click();
        await group("ENEMIES").waitFor();
        await page.getByRole("button",{name:"Other built-in groups",exact:true}).click();
        await group("ENEMIES").waitFor({state:"hidden"});
        await select('DNR');
        await panel('DNR').waitFor();
        await shot('desktop-large-group');

        await group('Trade Partners').getByRole('checkbox').check();
        await search.fill('Rose');
        await select('Border Watch');
        await panel('Border Watch').getByRole('button',{name:'Rose',exact:true}).click();
        await page.getByRole('dialog',{name:'Alliance Rose'}).getByRole('button',{name:'DNR',exact:true}).click();
        await panel('DNR').waitFor();
        assert.equal(await group('Trade Partners').getByRole('checkbox').isChecked(), true);
        await select('Border Watch');
        await panel('Border Watch').getByRole('button',{name:'Copy members'}).click();
        const copy = page.getByRole('dialog').last();
        await copy.getByRole('textbox',{name:'Coalition copy preview'}).waitFor();
        const current = await copy.getByRole('textbox',{name:'Coalition copy preview'}).inputValue();
        assert.ok(current.includes('AA:77') && current.includes('AA:78') && !current.includes('AA:88'),current);
        assert.ok(current.includes('guild:9007199254741111'), current);
        await copy.getByRole('radio',{name:/Checked/}).click();
        assert.equal(await copy.getByRole('textbox',{name:'Coalition copy preview'}).inputValue(),'AA:88');
        await shot('copy-checked');
        await page.keyboard.press('Escape');
        await page.getByRole('button',{name:'Copy checked (1)',exact:true}).waitFor();
        const member = panel('Border Watch').getByRole("group",{name:"Northglass",exact:true});
        await member.getByRole('button',{name:'Remove',exact:true}).click();
        assert.equal(submissions.length,0);
        await member.getByRole('button',{name:'Remove?',exact:true}).click();
        await page.getByText('Removed Northglass from Border Watch',{exact:false}).first().waitFor();
        assert.equal(submissions.length,1);
        await page.keyboard.press('Escape');
        await panel('Border Watch').getByText('Northglass',{exact:true}).waitFor({state:'hidden'});
        assert.equal(await group('Trade Partners').getByRole('checkbox').isChecked(),true);
        await shot('desktop-after-removal');

        await panel("Border Watch").getByRole("button",{name:"Rose",exact:true}).click();
        await page.getByRole("dialog",{name:"Alliance Rose"}).getByRole("button",{name:"Add to coalition…"}).click();
        const addDialog = page.getByRole("dialog").last();
        const groupPicker = addDialog.getByRole("combobox").last();
        await groupPicker.waitFor();
        await addDialog.getByText("AA:Rose",{exact:true}).waitFor();
        await groupPicker.fill("Trade Partners");
        await page.getByRole("option",{name:"Trade Partners",exact:true}).click();
        await shot("member-add-context");
        await addDialog.getByRole("button",{name:"Add members",exact:true}).click();
        await addDialog.getByText("Added Rose to Trade Partners",{exact:false}).first().waitFor();
        assert.equal(addSubmissions.length,1);
        await page.keyboard.press("Escape");
        await select("Trade Partners");
        await panel("Trade Partners").getByRole("button",{name:"Rose",exact:true}).waitFor();
        await shot("after-add");

        await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
        await page.setViewportSize({width:390,height:844});
        assert.equal(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), true);
        await select('DNR');
        await panel('DNR').waitFor();
        await shot('narrow');
        await touch(tools);
        await menu.getByRole('menuitem', {name:'Copy shown groups…'}).waitFor();
        await shot('narrow-menu');
        await touch(menu.getByRole('menuitem',{name:'Copy shown groups…'}));
        await page.getByRole('textbox',{name:'Coalition copy preview'}).waitFor();
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({state:'hidden'});
        await panel('DNR').waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'narrow page overflow');
        await search.fill('Rose');
        await search.press('ArrowDown');
        await search.press('Enter');
        await shot('narrow-search');
    }
    // Start from an ordinary selected opponent; every edit comes from the same workspace.
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
    await page.setViewportSize({width:1440,height:900});
    contextual = true;
    const initialAdds = addSubmissions.length, initialRemoves = submissions.length;
    groups.find(group => group.name === 'DNR').members.push({id:91002,name:'Harbor Council',deleted:false});
    groups.push({name:'FA_FIRST',members:[{id:91002,name:'Harbor Council',deleted:false}]},
        {name:'IGNORE_FA',members:[{id:910020,name:'Harbor Council',deleted:false}]});
    // The known partner profile uses the same exact policy workspace.
    await page.setViewportSize({width:390,height:844});
    await cdp.send("Emulation.setTouchEmulationEnabled", {enabled:true,maxTouchPoints:1});
    await page.goto(origin + '/#/alliance/91002');
    await page.getByRole('heading',{name:'Harbor Council',exact:true}).waitFor();
    await touch(page.getByRole('button',{name:'Actions for Harbor Council',exact:true}));
    await touch(page.getByRole('menuitem',{name:'Alliance policy',exact:true}));
    const profileMemberships = page.getByRole('region',{name:'Coalition memberships of Harbor Council'});
    await profileMemberships.getByRole('button',{name:/^FA_FIRST/}).waitFor();
    await profileMemberships.getByRole('button',{name:/^DNR/}).waitFor();
    assert.equal(await profileMemberships.getByRole('button',{name:/^IGNORE_FA/}).count(),0);
    await shot('profile-policy');
    await touch(page.getByRole('dialog').last().getByRole('button',{name:'Close',exact:true}));
    await page.getByRole('heading',{name:'Harbor Council',exact:true}).waitFor();
    console.log('PASS alliance profile policy menu exact membership and return');
    await page.setViewportSize({width:1440,height:900});
    await cdp.send("Emulation.setTouchEmulationEnabled", {enabled:false,maxTouchPoints:1});
    const warNav = page.getByRole('link',{name:'War targets',exact:true}).first();
    if (!await warNav.isVisible()) await page.getByRole('button',{name:'War',exact:true}).click();
    await warNav.click();
    await page.getByRole('heading',{name:'War targets'}).waitFor();
    await page.getByRole('button',{name:'Change acting nation'}).click();
    const actorPicker = page.getByText('Choose acting nation',{exact:true}).locator('xpath=../..').getByRole('combobox');
    await actorPicker.fill('Alder Reach');
    await page.getByRole('option',{name:/^Alder Reach/}).first().click();
    await page.getByRole('button',{name:'Change acting nation'}).getByText('Alder Reach',{exact:true}).waitFor();
    const anyOpponent = page.getByRole('row').filter({has:page.getByRole('button',{name:'Inspect Harbor Council',exact:true})}).getByTitle(/^Select /).first();
    await anyOpponent.waitFor().catch(async error => { await shot('war-entry-failure'); console.error('War targets text:', (await page.locator('body').innerText()).slice(0,2300)); throw error; });
    contextualNation = (await anyOpponent.getAttribute('title')).slice('Select '.length);
    assert.ok(opponentIds[contextualNation], contextualNation);
    await anyOpponent.click();
    const decision = page.getByRole('region',{name:'Target decision: ' + contextualNation});
    await decision.getByRole('button',{name:'Check DNR',exact:true}).click();
    await decision.getByText('You CANNOT raid ' + contextualNation,{exact:true}).waitFor();
    await decision.getByRole('button',{name:'Alliance policy: Harbor Council'}).click();
    const memberships = page.getByRole('region',{name:'Coalition memberships of Harbor Council'});
    await memberships.getByRole('button',{name:/^DNR/}).waitFor();
    await memberships.getByRole('button',{name:/^FA_FIRST/}).waitFor();
    assert.equal(await memberships.getByRole('button',{name:/^IGNORE_FA/}).count(),0);
    assert.equal(contextualDnr,1);
    await shot('context-policy-desktop');
    await memberships.getByRole('button',{name:/^FA_FIRST/}).click();
    await panel('FA_FIRST').getByText('Harbor Council',{exact:true}).waitFor();
    await page.getByRole('button',{name:/Harbor Council memberships/}).click();
    await memberships.getByRole('button',{name:'Add to coalition',exact:true}).click();
    const contextualAdd = page.getByRole('dialog').last();
    await contextualAdd.getByRole('combobox').last().fill('Trade Partners');
    await page.getByRole('option',{name:'Trade Partners',exact:true}).click();
    assert.equal(addSubmissions.length,initialAdds);
    await contextualAdd.getByRole('button',{name:'Add to coalition',exact:true}).click();
    assert.equal(addSubmissions.length,initialAdds);
    await contextualAdd.getByRole('button',{name:'Confirm add',exact:true}).click();
    await contextualAdd.getByText('Added Harbor Council to Trade Partners',{exact:false}).first().waitFor();
    assert.deepEqual(addSubmissions.at(-1),{alliances:'AA:91002',coalitionName:'Trade Partners'});
    // Return to the workspace tab rather than disposing the selection and initiating a new read path.
    await contextualAdd.getByRole('tab',{name:/Alliance policy/}).click();
    await memberships.getByRole('button',{name:/^Trade Partners/}).waitFor();
    const dnrRow = memberships.getByRole('button',{name:/^DNR/}).locator('xpath=..');
    denyExactMutation = true;
    await dnrRow.getByRole('button',{name:'Remove',exact:true}).click();
    assert.equal(submissions.length,initialRemoves);
    await dnrRow.getByRole('button',{name:'Remove from DNR?',exact:true}).click();
    await page.getByText('You do not have permission to set this coalition',{exact:false}).first().waitFor();
    await page.getByRole('tab',{name:/Alliance policy/}).click();
    await memberships.getByRole('button',{name:/^DNR/}).waitFor();
    denyExactMutation = false;
    const retry = dnrRow.getByRole('button',{name:'Remove',exact:true});
    if (await retry.isVisible()) await retry.click();
    await dnrRow.getByRole('button',{name:'Remove from DNR?',exact:true}).click();
    await page.getByText('Removed Harbor Council from DNR',{exact:false}).first().waitFor();
    assert.deepEqual(submissions.at(-1),{alliances:'AA:91002',coalitionName:'DNR'});
    await page.getByRole('tab',{name:/Alliance policy/}).click();
    await memberships.getByRole('button',{name:/^DNR/}).waitFor({state:'hidden'});
    await page.getByRole('dialog').last().getByRole('button',{name:'Close',exact:true}).click();
    await decision.getByText('You CANNOT raid ' + contextualNation,{exact:true}).waitFor();
    assert.equal(contextualDnr,1);
    await decision.getByText('Previous DNR check',{exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await cdp.send("Emulation.setTouchEmulationEnabled", {enabled:true,maxTouchPoints:1});
    await touch(decision.getByRole('button',{name:'Alliance policy: Harbor Council'}));
    await memberships.getByRole('button',{name:/^FA_FIRST/}).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Add to coalition' && !b.disabled && b.getBoundingClientRect().height));
    await shot('context-policy-touch');
    await page.keyboard.press('Escape');
    await decision.getByText('You CANNOT raid ' + contextualNation,{exact:true}).waitFor();
    console.log('PASS contextual exact policy membership, mutation review/denial/readback and retained DNR result desktop/touch');
    if (!policyOnly) {
        permitted = false;
        await cdp.send("Emulation.setTouchEmulationEnabled", {enabled:false});
        await page.setViewportSize({width:1440,height:900});
        await page.reload();
        await page.getByRole('heading',{name:'War targets'}).waitFor();
        if (!await nav.isVisible()) await page.getByRole('button',{name:'Server',exact:true}).click();
        await nav.click();
        await panel("Border Watch").waitFor();
        assert.equal(await panel("Border Watch").getByRole("button",{name:"Add members"}).isDisabled(), true);
        assert.equal(await panel("Border Watch").getByRole("button",{name:"Remove",exact:true}).count(), 0);
        console.log('PASS coalition navigation, built-in discovery, cross-group inspection, exact copy scopes, confirmed removal and contextual add/readback, permission denial, keyboard/copy/export/refresh menu and narrow touch layout');
    }
    console.log('Coalition captures: '+runDir);
} finally {
    await browser.close();
    await lab.close();
}
