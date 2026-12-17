import assert from 'node:assert/strict';

export async function checkAllianceWars({ page, go, visible, shot }) {
    const homeAlliance = page.getByRole('link', { name: 'Your alliance: Copper Coast', exact: true });
    await visible(homeAlliance);
    await homeAlliance.click();
    await visible(page.getByRole('heading', { name: 'Copper Coast', exact: true }));
    await visible(page.getByRole('link', { name: /Members/ }).first());
    await visible(page.getByRole('link', { name: /Applicants/ }).first());
    await visible(page.getByRole('link', { name: /Taxable/ }).first());
    await shot('alliance-overview-wide-touch');
    await page.getByRole('button', { name: 'Diagram', exact: true }).click();
    const treatyDialog = page.getByRole('dialog', { name: '/treaty list', exact: true });
    await visible(treatyDialog);
    // Autofocused alliance expression may open the shared autocomplete.
    // Blur it deliberately before leaving the command.
    await treatyDialog.getByText('/treaty list', { exact: true }).first().click();
    const boundAlliance = await treatyDialog.locator('input, textarea').evaluateAll(inputs => inputs.map(input => input.value));
    assert.ok(boundAlliance.includes('AA:91001'), 'Treaty list must start with the inspected alliance');
    await shot('alliance-treaty-continuation');
    await treatyDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await treatyDialog.waitFor({state:'hidden'});
    const warRequest = page.waitForRequest(r => r.url().includes('/api/query') && r.postData()?.includes('warsinvolving'));
    await page.getByRole('tab', { name:'Wars' }).click();
    const request = await warRequest;
    const query = JSON.parse(new URLSearchParams(request.postData()).get('queries')).find(([name]) => name === 'warsinvolving')[1];
    assert.equal(query.coalition1, 'AA:91001');
    assert.equal(query.includeInactiveWars, 'false');
    assert.match(query.allowedWarStatuses, /OFFERED_PEACE/);
    const region = page.getByRole('region', { name: 'Wars' });
    const opponent = name => region.getByRole('link', { name, exact:true });
    await visible(opponent('Iron Shoals'));
    await visible(opponent('Stillwater'));
    await visible(opponent('Frost Rampart'));
    assert.equal(await opponent('Iron Shoals').getAttribute('href'), 'https://politicsandwar.com/nation/id=92007');
    assert.equal(await opponent('93002').getAttribute('href'), 'https://politicsandwar.com/nation/war/timeline/war=93002');
    await shot('alliance-wars-wide-touch');
    console.log('Wide touch first war link y:', (await opponent('Stillwater').boundingBox()).y);
    // Same synthetic session, same composed route, but Chromium fine-pointer mode.
    const emulation = await page.context().newCDPSession(page);
    await emulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await shot('alliance-wars-desktop');
    console.log('Fine pointer first war link y:', (await opponent('Stillwater').boundingBox()).y);
    await emulation.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    // Meridian declared this war before joining. It is not in the alliance-recorded read.
    assert.equal(await opponent('Locked Anchorage').count(), 0);
    const choose = async (names, expectedSelector, expectRead = true) => {
        await region.getByRole('button', { name: /^(Choose|Change) members$/ }).click();
        const picker = region.getByRole('group', { name: 'Choose alliance members' });
        const search = picker.getByRole('combobox');
        await visible(search);
        if (await picker.getByRole('button', {name:'Clear all selected options.'}).count())
            await picker.getByRole('button', {name:'Clear all selected options.'}).click();
        for (const name of names) {
            await search.fill(name);
            await page.getByRole('option', {name: new RegExp(name)}).click();
        }
        if (names.includes('Northglass')) await shot('alliance-wars-picker-narrow');
        if (!expectRead) {
            await picker.getByRole('button', {name:'View wars'}).click();
            return;
        }
        const [scoped] = await Promise.all([
            page.waitForRequest(r => r.url().includes('/api/query') && r.postData()?.includes('warsinvolving')),
            picker.getByRole('button', {name:'View wars'}).click(),
        ]);
        const params = JSON.parse(new URLSearchParams(scoped.postData()).get('queries')).find(([name]) => name === 'warsinvolving')[1];
        assert.equal(params.coalition1, expectedSelector);
    };
    await choose(['Alder Reach'], 'nation:92001');
    await visible(opponent('Iron Shoals'));
    await visible(opponent('Stillwater'));
    assert.equal(await opponent('Frost Rampart').count(), 0);
    await shot('alliance-wars-member');
    await choose(['Alder Reach', 'Meridian Vale'], 'nation:92001,nation:92003');
    await visible(opponent('Locked Anchorage'));
    await visible(opponent('Frost Rampart'));
    await visible(opponent('Iron Shoals'));
    await shot('alliance-wars-group');
    // A pasted actual Discord war timeline link resolves independently of the
    // selected population's returned list and stays in the current activity.
    await region.getByRole('button', {name:'War lookup', exact:true}).click();
    const lookup = region.getByRole('region', {name:'Find a war'});
    const input = lookup.getByRole('textbox', {name:'War URL or ID'});
    await input.fill('https://politicsandwar.com.evil.test/nation/war/timeline/war=93002');
    await lookup.getByRole('button', {name:'Find war'}).click();
    await visible(lookup.getByRole('alert'));
    await input.fill('https://politicsandwar.com/nation/war/timeline/war=93002');
    const [exactRequest] = await Promise.all([
        page.waitForRequest(r => r.url().includes('/api/query') && r.postData()?.includes('DBWar') && r.postData()?.includes('93002')),
        lookup.getByRole('button', {name:'Find war'}).click(),
    ]);
    const exactArgs = JSON.parse(new URLSearchParams(exactRequest.postData()).get('queries')).find(([name]) => name === 'table')[1];
    assert.equal(exactArgs.selection_str, '93002');
    assert.equal(exactArgs.type, 'DBWar');
    await visible(lookup.getByRole('link', {name:'War #93002'}));
    await visible(lookup.getByText('Defensive', {exact:true}));
    await visible(lookup.getByRole('button', {name:'Find counters for Iron Shoals'}));
    await shot('alliance-war-explicit-entry');
    // Exact war is independent of the selected nations and enemy counter target.
    await lookup.getByRole('button',{name:'War actions for War #93002',exact:true}).click();
    const warActions = page.getByRole('dialog',{name:'War #93002 · Actions',exact:true});
    await visible(warActions.getByRole('option',{name:'War summary',exact:true}));
    await warActions.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    await shot('alliance-war-contextual-actions');
    await warActions.getByRole('combobox',{name:'Search war actions'}).fill('/stats_war warcost');
    await warActions.getByRole('option',{name:/War cost breakdown/}).click();
    const warEditor = page.getByRole('dialog',{name:'War cost breakdown · War #93002',exact:true});
    await visible(warEditor);
    assert.equal(await warEditor.locator('[data-arg-name="war"]').count(),0);
    assert.equal(await warEditor.locator('[data-arg-name="reimburse"]').count(),0);
    const [cost] = await Promise.all([
        page.waitForRequest(r => new URL(r.url()).pathname.startsWith('/sse/') && decodeURIComponent(new URL(r.url()).pathname.slice('/sse/'.length)).replaceAll('/',' ') === 'stats_war warcost'),
        warEditor.getByRole('button',{name:'War cost breakdown',exact:true}).click(),
    ]);
    assert.deepEqual(Object.fromEntries(new URL(cost.url()).searchParams),{war:'93002'});
    await visible(warEditor.getByText(/Iron Shoals losses/).first());
    assert.equal(await warEditor.getByRole('button',{name:'Reimburse',exact:true}).isEnabled(),false);
    await shot('alliance-war-contextual-cost');
    await warEditor.getByRole('button',{name:'Close',exact:true}).click();
    await warEditor.waitFor({state:'hidden'});
    await visible(lookup.getByRole('link',{name:'War #93002'}));
    console.log('PASS exact-war chooser, cost read, reimbursement fence and return');

    await lookup.getByRole('button', {name:'Find counters for Iron Shoals'}).click();
    const exactCommand = page.getByRole('dialog',{name:'Coordinate · Iron Shoals',exact:true});
    await visible(exactCommand);
    await exactCommand.getByRole('button',{name:'Find war counters',exact:true}).click();
    await visible(exactCommand.getByText('Northglass',{exact:true}));
    await exactCommand.getByRole('button',{name:'Close',exact:true}).click();
    await exactCommand.waitFor({state:'hidden'});
    await visible(lookup.getByRole('link',{name:'War #93002'}));
    await lookup.getByRole('button',{name:'Close war lookup'}).click();
    await visible(region.getByText('Alder Reach, Meridian Vale',{exact:true}));
    await visible(opponent('Locked Anchorage'));

    // History uses the SAME selected group and returns wars declared anywhere
    // in the selected UTC day, including an ended pre-join war.
    await region.getByRole('button',{name:'History',exact:true}).click();
    await region.getByLabel('Declared from (UTC)').fill('2026-10-12');
    await region.getByLabel('Through (UTC)').fill('2026-10-12');
    const [historical] = await Promise.all([
        page.waitForRequest(r => r.url().includes('/api/query') && r.postData()?.includes('warsinvolving')),
        region.getByRole('button',{name:'View history'}).click(),
    ]);
    const historyArgs = JSON.parse(new URLSearchParams(historical.postData()).get('queries')).find(([name]) => name === 'warsinvolving')[1];
    assert.equal(historyArgs.coalition1,'nation:92001,nation:92003');
    assert.equal(historyArgs.includeInactiveWars,'true');
    assert.equal(historyArgs.startTime,String(Date.parse('2026-10-12T00:00:00Z')));
    assert.equal(historyArgs.endTime,String(Date.parse('2026-10-12T23:59:59.999Z')));
    assert.equal(historyArgs.allowedWarStatuses,undefined);
    await visible(opponent('93090'));
    await visible(opponent('93091'));
    assert.equal(await region.getByRole('button',{name:/Find counters for|Actions for/}).count(),0);
    await shot('alliance-wars-history');
    await page.getByRole('tab',{name:'Overview'}).click();
    await page.getByRole('tab',{name:'Wars'}).click();
    await visible(opponent('93091'));
    await region.getByRole('button',{name:'Entire alliance',exact:true}).click();
    await visible(opponent('93090'));
    await opponent('93091').waitFor({state:'hidden'});
    await region.getByRole('button',{name:'Active',exact:true}).click();
    await visible(opponent('Stillwater'));
    await choose(['Alder Reach','Meridian Vale'],'nation:92001,nation:92003', false);
    await visible(opponent('Locked Anchorage'));
    await page.getByRole('tab', {name:'Overview'}).click();
    await visible(page.getByText('Bank stockpile (est.)',{exact:true}));
    await page.getByRole('tab', {name:'Wars'}).click();
    await visible(region.getByText('Alder Reach, Meridian Vale', {exact:true}));
    await visible(opponent('Locked Anchorage'));
    await region.getByRole('button',{name:/^Defensive 2/}).click();
    await visible(opponent('Iron Shoals'));
    await opponent('Stillwater').waitFor({state:'hidden'});
    await region.getByRole('searchbox',{name:'Filter wars'}).fill('Iron');
    await opponent('Frost Rampart').waitFor({state:'hidden'});
    await emulation.send('Emulation.setTouchEmulationEnabled', {enabled:false});
    await region.getByRole('button',{name:'Find counters for Iron Shoals'}).click();
    const command = page.getByRole('dialog', { name:'Coordinate · Iron Shoals', exact:true });
    await visible(command);
    await command.getByRole('checkbox',{name:'Hide weaker nations',exact:true}).check();
    await shot('alliance-counter-options');
    const [counter] = await Promise.all([
        page.waitForRequest(r => decodeURIComponent(new URL(r.url()).pathname).replaceAll('/',' ').includes('sse war counter nation')),
        command.getByRole('button', {name:'Find war counters',exact:true}).click({timeout:10000}),
    ]);
    const args = new URL(counter.url()).searchParams;
    assert.match(args.get('target'), /^(nation:)?92007$|\/nation\/id=92007$/);
    assert.match(args.get('filterWeak'), /^true$/i);
    await visible(command.getByText('Northglass', {exact:true}));
    await shot('alliance-counter-result');
    let coordinationRequests = [];
    const recordCoordination = request => {
        const path = decodeURIComponent(new URL(request.url()).pathname).replaceAll('/', ' ');
        if (path.includes('sse spy counter') || path.includes('sse war room ')) coordinationRequests.push(request);
    };
    page.on('request', recordCoordination);
    await command.getByRole('tab',{name:'Spy counters',exact:true}).click();
    await visible(command.getByRole('button',{name:/^Find spy counters/}));
    assert.equal(coordinationRequests.length, 0, 'No eager spy or room lookup.');
    await command.getByRole('tab',{name:'Spy counters',exact:true}).waitFor({state:'visible'});
    await shot('alliance-spy-counter-options');
    await command.getByRole('button',{name:/^Find spy counters/}).click();
    const spyResult = command.getByRole('region',{name:'Spy recommendations'});
    await visible(spyResult.getByText('3 recommended',{exact:true}));
    await visible(spyResult.getByText('Northglass',{exact:true}));
    await visible(spyResult.getByText('Meridian Vale',{exact:true}));
    await visible(spyResult.getByText('Alder Reach',{exact:true}));
    await visible(spyResult.getByText('92%',{exact:true}));
    await visible(spyResult.getByText('96.25%',{exact:true}));
    await visible(spyResult.getByLabel('Enemy spies: 24',{exact:true}));
    await visible(spyResult.getByText('48',{exact:true}));
    const rankedButtons = spyResult.getByRole('button',{name:/^Inspect (Northglass|Meridian Vale|Alder Reach)$/});
    assert.deepEqual(await rankedButtons.allTextContents(), ['Northglass','Meridian Vale','Alder Reach']);
    await shot('alliance-spy-counter-result');
    const [inspectRequest] = await Promise.all([
        page.waitForRequest(r => decodeURIComponent(new URL(r.url()).pathname).replaceAll('/',' ').includes('sse who')),
        spyResult.getByRole('button',{name:'Inspect Northglass',exact:true}).click(),
    ]);
    assert.equal(new URL(inspectRequest.url()).searchParams.get('nationOrAlliances'),'nation:92002');
    const inspected = page.getByRole('dialog',{name:'Inspect Northglass',exact:true});
    await visible(inspected.getByRole('link',{name:'Open in P&W'}));
    await inspected.getByRole('button',{name:'Close',exact:true}).click();
    await inspected.waitFor({state:'hidden'});
    await visible(spyResult.getByText('3 recommended',{exact:true}));
    await spyResult.getByText('Original result',{exact:true}).click();
    await visible(spyResult.getByText(/SPIES \(covert\) with 48 spies/));
    await spyResult.getByText('Original result',{exact:true}).click();
    const spyArgs = new URL(coordinationRequests[0].url()).searchParams;
    assert.equal(spyArgs.get('enemy'), 'https://politicsandwar.com/nation/id=92007');
    assert.ok(spyArgs.get('operations').includes('SPIES'));
    assert.ok(!spyArgs.get('operations').includes('INTEL'));
    assert.ok(!spyArgs.get('counterWith'));
    const counterWith = command.getByRole('tabpanel',{name:'Spy counters'}).getByLabel('Countering nations');
    await counterWith.fill('nation:92002');
    await command.getByLabel('Success threshold (%)').fill('101');
    await visible(spyResult.getByLabel('Applied spy criteria').getByText('Any odds',{exact:true}));
    assert.ok(await command.getByRole('button',{name:/^Find spy counters/}).isDisabled());
    await command.getByLabel('Success threshold (%)').fill('80');
    await command.getByText('Sabotage targets ·',{exact:false}).first().click();
    await command.getByRole('button',{name:'Clear all',exact:true}).click();
    assert.ok(await command.getByRole('button',{name:/^Find spy counters/}).isDisabled());
    await command.getByRole('group',{name:'Operations',exact:true}).getByRole('button',{name:'Spies',exact:true}).click();
    await command.getByRole('button',{name:/^Find spy counters/}).click();
    await visible(spyResult.getByText('1 recommended',{exact:true}));
    await visible(spyResult.getByText('Northglass',{exact:true}));
    assert.equal(await command.getByLabel('Success threshold (%)').inputValue(),'80');
    const chosenSpyArgs = new URL(coordinationRequests[1].url()).searchParams;
    assert.equal(chosenSpyArgs.get('enemy'), spyArgs.get('enemy'));
    assert.equal(chosenSpyArgs.get('counterWith'), 'nation:92002');
    assert.equal(chosenSpyArgs.get('minSuccess'), '80');
    assert.equal(chosenSpyArgs.get('operations'), 'SPIES');
    await shot('alliance-spy-counter-selected');

    await command.getByRole('tab',{name:'War counters',exact:true}).click();
    const northglass = command.getByRole('checkbox',{name:'Select Northglass',exact:true});
    const meridian = command.getByRole('checkbox',{name:'Select Meridian Vale',exact:true});
    await northglass.check();
    await meridian.check();
    await shot('alliance-counter-selected');
    await command.getByRole('button',{name:'Review in war room',exact:true}).click();
    assert.equal(coordinationRequests.length, 2, 'Selection does not create or look up a room.');
    const room = command.getByRole('tabpanel',{name:'War room'});
    const participantsGroup = room.getByRole('group',{name:'Participants'});
    await visible(participantsGroup.getByText('2 selected',{exact:true}));
    await visible(participantsGroup.getByText('Northglass',{exact:true}));
    await visible(participantsGroup.getByText('Meridian Vale',{exact:true}));
    await shot('alliance-counter-room-seed');
    await room.getByRole('checkbox',{name:'Ping on Discord'}).check();
    await command.getByRole('tab',{name:'War counters',exact:true}).click();
    await meridian.uncheck();
    await command.getByRole('button',{name:'Review in war room',exact:true}).click();
    await visible(room.getByText('Selected counters: Northglass',{exact:true}));
    await visible(participantsGroup.getByText('2 selected',{exact:true}));
    await room.getByRole('button',{name:'Keep room draft'}).click();
    await visible(participantsGroup.getByText('2 selected',{exact:true}));
    await command.getByRole('tab',{name:'War counters',exact:true}).click();
    await command.getByRole('button',{name:'Review in war room',exact:true}).click();
    await room.getByRole('button',{name:'Replace participants'}).click();
    await visible(participantsGroup.getByText('1 selected',{exact:true}));
    assert.equal(await room.getByRole('checkbox',{name:'Ping on Discord'}).isChecked(), true, 'Participant replacement does not reset other room choices.');
    await room.getByRole('checkbox',{name:'Ping on Discord'}).uncheck();
    assert.equal(coordinationRequests.length, 2, 'Neither accepting nor declining draft changes calls the backend.');
    await command.getByRole('button',{name:'Find rooms',exact:true}).click();
    await visible(command.getByRole('link',{name:'#war-iron-shoals'}));
    assert.equal(new URL(coordinationRequests[2].url()).searchParams.get('nation'), 'https://politicsandwar.com/nation/id=92007');
    await shot('alliance-officer-room-result');
    const create = command.getByRole('button',{name:'Review room update',exact:true});
    await visible(participantsGroup.getByText('Northglass',{exact:true}));
    assert.equal(coordinationRequests.length, 3);
    await visible(command.getByRole('link',{name:'#war-iron-shoals'}));
    await create.click();
    assert.equal(coordinationRequests.length, 3, 'Review alone must not send.');
    await command.getByRole('button',{name:'Confirm room update',exact:true}).click();
    await visible(command.getByText(/Added Northglass/));
    const created = new URL(coordinationRequests[3].url()).searchParams;
    assert.equal(created.get('enemy'), spyArgs.get('enemy'));
    assert.equal(created.get('attackers'), 'https://politicsandwar.com/nation/id=92002');
    assert.equal(created.get('max'), '1');
    await visible(command.getByText(/Previous lookup/));
    await shot('alliance-officer-room-created');
    await command.getByRole('button',{name:'Refresh rooms',exact:true}).click();
    await visible(command.getByRole('region',{name:'Discord war rooms'}).getByRole('link',{name:'Northglass'}));

    await command.getByRole('tab',{name:'War counters',exact:true}).click();
    await visible(command.getByText('Northglass',{exact:true}));
    await command.getByRole('tab',{name:'Spy counters',exact:true}).click();
    await visible(spyResult.getByText('1 recommended',{exact:true}));
    assert.equal(await counterWith.inputValue(),'nation:92002');
    assert.equal(await command.getByLabel('Success threshold (%)').inputValue(),'80');
    page.off('request', recordCoordination);
    await command.getByRole('button',{name:'Close',exact:true}).click();
    await command.waitFor({state:'hidden'});
    assert.equal(await region.getByRole('searchbox',{name:'Filter wars'}).inputValue(),'Iron');
    await visible(region.getByText('Alder Reach, Meridian Vale', {exact:true}));
    await visible(opponent('Iron Shoals'));
    await region.getByRole('searchbox',{name:'Filter wars'}).fill('');
    await emulation.send('Emulation.setTouchEmulationEnabled', {enabled:true,maxTouchPoints:1});
    await page.setViewportSize({width:390,height:844});
    await visible(opponent('Iron Shoals'));
    const narrowCounter = region.getByRole('button',{name:'Actions for Iron Shoals'});
    const buttonBounds = await narrowCounter.boundingBox();
    assert.ok(buttonBounds && buttonBounds.x >= 0 && buttonBounds.x + buttonBounds.width <= 390,
        'Counter action should be in the initial narrow viewport');
    assert.ok(await narrowCounter.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return !!hit && el.contains(hit);
    }), 'Enemy actions should be reachable without horizontal scrolling.');
    await visible(region.getByText('Alder Reach, Meridian Vale', {exact:true}));
    console.log('Narrow pointer coarse:', await page.evaluate(() => matchMedia('(pointer: coarse)').matches));
    await shot('alliance-wars-narrow');
    await narrowCounter.tap();
    await page.getByRole('menuitem',{name:'War counters',exact:true}).tap();
    await visible(command);
    await visible(command.getByRole('button',{name:'Find war counters',exact:true}));
    await shot('alliance-counter-narrow');
    await command.getByRole('button',{name:'Find war counters',exact:true}).tap();
    await visible(command.getByText('Northglass', {exact:true}));
    await shot('alliance-counter-narrow-result');
    await command.getByRole('checkbox',{name:'Select Northglass',exact:true}).tap();
    await command.getByRole('button',{name:'Review in war room',exact:true}).tap();
    await visible(command.getByRole('group',{name:'Participants'}).getByText('1 selected',{exact:true}));
    await visible(command.getByRole('group',{name:'Participants'}).getByText('Northglass',{exact:true}));
    await shot('alliance-counter-narrow-room-seed');
    await command.getByRole('button',{name:'Close',exact:true}).tap();
    await command.waitFor({state:'hidden'});
    // Discover the same direct spy/room actions without first running a war counter.
    await region.getByRole('button',{name:'Actions for Iron Shoals'}).tap();
    await page.getByRole('menuitem',{name:'Spy counters',exact:true}).tap();
    await visible(command.getByRole('button',{name:/^Find spy counters/}));
    await command.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => undefined))));
    await shot('alliance-spy-counter-narrow');
    await command.getByRole('button',{name:'Find spy counters',exact:true}).tap();
    await visible(spyResult.getByText('3 recommended',{exact:true}));
    await visible(spyResult.getByText('92%',{exact:true}));
    console.log('Narrow spy first candidate y:', (await spyResult.getByRole('button',{name:'Inspect Northglass',exact:true}).boundingBox()).y);
    await shot('alliance-spy-counter-narrow-result');
    // The shared grid scrolls to the additional comparison metrics without
    // losing candidate identity; source amounts remain exact.
    await spyResult.getByText('$610,000',{exact:true}).scrollIntoViewIfNeeded();
    await visible(spyResult.getByRole('button',{name:'Inspect Northglass',exact:true}));
    await spyResult.getByText('12 spies',{exact:true}).scrollIntoViewIfNeeded();
    await shot('alliance-spy-counter-narrow-quantities');
    // Cutoff remains editable without leaving the result; strict equality
    // excludes the 92% candidate. Preserve the previous results until run.
    await command.getByLabel('Success threshold (%)').fill('92');
    await visible(spyResult.getByText('3 recommended',{exact:true}));
    await visible(spyResult.getByLabel('Applied spy criteria').getByText('Any odds',{exact:true}));
    await command.getByRole('button',{name:'Find spy counters',exact:true}).tap();
    await visible(spyResult.getByText('1 recommended',{exact:true}));
    await visible(spyResult.getByText('Meridian Vale',{exact:true}));
    await command.getByLabel('Success threshold (%)').fill('100');
    await command.getByRole('button',{name:'Find spy counters',exact:true}).tap();
    await visible(spyResult.getByText('No recommended operations.',{exact:true}));
    await visible(spyResult.getByLabel('Enemy spies: 24',{exact:true}));
    await shot('alliance-spy-counter-narrow-empty');
    await command.getByText('Sabotage targets ·',{exact:false}).first().tap();
    await command.getByRole('button',{name:'Clear all',exact:true}).tap();
    await command.getByRole('group',{name:'Operations',exact:true}).getByRole('button',{name:'Missiles',exact:true}).tap();
    await command.getByRole('button',{name:'Find spy counters',exact:true}).tap();
    await visible(command.getByText('No nations found',{exact:true}));
    assert.equal(await spyResult.count(),0,'Plain source failure must not become an empty comparison.');
    await command.getByRole('tab',{name:'War room',exact:true}).tap();
    await command.getByRole('button',{name:'Find rooms',exact:true}).tap();
    await visible(command.getByRole('region',{name:'Discord war rooms'}).getByRole('link',{name:'Northglass',exact:true}));
    await command.getByRole('button',{name:'Create / add participants',exact:true}).tap();
    await visible(command.getByRole('group',{name:'Participants'}));
    await shot('alliance-room-narrow-result');
    await command.getByRole('button',{name:'Close',exact:true}).tap();
    await command.waitFor({state:'hidden'});
    await choose(['Northglass'], 'nation:92002');
    await visible(region.getByText('No active wars for this selection.', {exact:true}));
    await shot('alliance-wars-quiet-narrow');
    await region.getByRole('button', {name:'Entire alliance', exact:true}).click();
    await visible(opponent('Iron Shoals'));
    assert.equal(await opponent('Locked Anchorage').count(), 0);
    // Narrow direct historical lookup still shows identities and correct state,
    // without altering the active comparison.
    await region.getByRole('button',{name:'War lookup',exact:true}).click();
    await lookup.getByRole('textbox',{name:'War URL or ID'}).fill('93090');
    await lookup.getByRole('button',{name:'Find war'}).click();
    await visible(lookup.getByRole('link',{name:'War #93090'}));
    await visible(lookup.getByText('Opponent won',{exact:true}));
    assert.equal(await lookup.getByRole('button',{name:/Find counters for|Actions for/}).count(),0);
    await lookup.getByRole('button',{name:'War actions for War #93090',exact:true}).tap();
    await visible(page.getByRole('dialog',{name:'War #93090 · Actions',exact:true}));
    await page.getByRole('dialog',{name:'War #93090 · Actions',exact:true}).evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    await shot('alliance-war-contextual-phone');
    await page.getByRole('dialog',{name:'War #93090 · Actions',exact:true}).getByRole('button',{name:'Close',exact:true}).tap();
    await shot('alliance-war-historical-narrow');
    await lookup.getByRole('button',{name:'Close war lookup'}).click();
    await page.setViewportSize({width:1440,height:900});

    // Cold companion entry with an explicit war and participating member.
    await go('/alliance/91001?war=93091&member=92003');
    await visible(page.getByRole('tab',{name:'Wars',selected:true}));
    await visible(lookup.getByRole('link',{name:'War #93091'}));
    await visible(lookup.getByText('Offensive',{exact:true}));
    await visible(lookup.getByRole('link',{name:'Meridian Vale'}));
    await shot('alliance-war-alert-entry');
    await lookup.getByRole('button',{name:'History for Meridian Vale'}).click();
    assert.equal(await region.getByLabel('Declared from (UTC)').inputValue(),'2026-10-05');
    assert.equal(await region.getByLabel('Through (UTC)').inputValue(),'2026-10-19');
    const [continued] = await Promise.all([
        page.waitForRequest(r => r.url().includes('/api/query') && r.postData()?.includes('warsinvolving')),
        region.getByRole('button',{name:'View history'}).click(),
    ]);
    const continuedArgs = JSON.parse(new URLSearchParams(continued.postData()).get('queries')).find(([name]) => name === 'warsinvolving')[1];
    assert.equal(continuedArgs.coalition1,'nation:92003');
    assert.equal(continuedArgs.includeInactiveWars,'true');
    await visible(opponent('93091'));
    await lookup.getByRole('button',{name:'Close war lookup'}).click();
    await visible(opponent('93091'));
    await visible(region.getByText('Meridian Vale',{exact:true}).first());
    await shot('alliance-war-history-continuation');
    await region.getByRole('button',{name:'Active',exact:true}).click();
    await region.getByRole('button',{name:'Entire alliance',exact:true}).click();
    await visible(opponent('Iron Shoals'));

    // The ordinary War targets is also an entry when no alliance is inspected.
    await page.getByRole('link',{name:'War targets',exact:true}).click();
    await visible(page.getByRole('heading',{name:'War targets'}));
    await page.getByRole('button',{name:'War lookup',exact:true}).click();
    const globalLookup = page.getByRole('region',{name:'Find a war'});
    await globalLookup.getByRole('textbox',{name:'War URL or ID'}).fill('93002');
    await globalLookup.getByRole('button',{name:'Find war'}).click();
    await visible(globalLookup.getByRole('link',{name:'War #93002'}));
    await visible(globalLookup.getByText('Defensive',{exact:true}));
    await shot('war-finder-exact-entry');
    await globalLookup.getByRole('textbox',{name:'War URL or ID'}).fill('999999');
    await globalLookup.getByRole('button',{name:'Find war'}).click();
    await visible(globalLookup.getByText('War #999999 not found.',{exact:true}));
    await globalLookup.getByRole('button',{name:'Close war lookup'}).click();
    await visible(page.getByRole('heading',{name:'War targets'}));

    // Expert entry uses the same recognized-result adapter with no enemy-workspace provider.
    await go('/home');
    const homeSearch = page.getByRole('searchbox',{name:'Find a tool or command',exact:true});
    await homeSearch.fill('/spy counter');
    await page.getByRole('button',{name:'/spy counter',exact:true}).click();
    const expert = page.getByRole('dialog',{name:'/spy counter',exact:true});
    await visible(expert);
    const enemyInput = expert.locator('[data-arg-name="enemy"]').locator('input:visible,textarea:visible').first();
    await enemyInput.fill('Iron Shoals');
    const enemyOption = page.getByRole('option',{name:/Iron Shoals/}).first();
    if (await enemyOption.isVisible().catch(()=>false)) await enemyOption.click();
    else await enemyInput.press('Tab');
    const operationInput = expert.locator('[data-arg-name="operations"]').getByRole('combobox').first();
    await operationInput.fill('SPIES');
    await page.getByRole('option',{name:/^SPIES$/i}).click();
    await expert.getByText('/spy counter',{exact:true}).first().click();
    const [expertRequest] = await Promise.all([
        page.waitForRequest(r => decodeURIComponent(new URL(r.url()).pathname).replaceAll('/',' ').includes('sse spy counter')),
        expert.getByRole('button',{name:'Run',exact:true}).click(),
    ]);
    assert.equal(new URL(expertRequest.url()).searchParams.get('operations'),'SPIES');
    const expertResult = expert.getByRole('region',{name:'Spy recommendations'});
    await visible(expertResult.getByText('1 recommended',{exact:true}));
    await visible(expertResult.getByRole('button',{name:'Inspect Iron Shoals',exact:true}));
    await visible(expertResult.getByLabel('Applied spy criteria').getByText('Spies',{exact:true}));
    await shot('expert-spy-counter-result');
    await expert.getByRole('button',{name:'Close',exact:true}).click();
    await expert.waitFor({state:'hidden'});
    assert.equal(await homeSearch.inputValue(),'/spy counter');

    // Public inspected opponent's alliance is not the selected guild.
    await go('/alliance/91002');
    await visible(page.getByRole('heading',{name:'Harbor Council',exact:true}));
    await page.getByRole('tab',{name:'Wars'}).click();
    await visible(opponent('Alder Reach'));
    assert.equal(await region.getByRole('button',{name:/Find counters for|Actions for/}).count(), 0);
    await shot('alliance-wars-public-opponent');
    await page.getByRole('tab',{name:'Overview'}).click();
    await visible(page.getByText('Bank stockpile (est.)',{exact:true}));
    // Switch using the ordinary guild-selection screen, then revisit both
    // alliances. The old guild's counter affordance must not survive.
    await go('/guild_select');
    await visible(page.getByRole('heading', {name:'Switch server',exact:true}));
    await page.getByRole('radio', {name:/Harbor Council/}).check();
    await page.getByRole('button',{name:'Switch server',exact:true}).click();
    await page.waitForURL('**/#/home');
    await visible(page.getByText('Harbor Council | Restricted',{exact:true}));
    await go('/alliance/91001');
    await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
    await page.getByRole('tab',{name:'Wars'}).click();
    await visible(opponent('Iron Shoals'));
    assert.equal(await region.getByRole('button',{name:/Find counters for|Actions for/}).count(), 0);
    await go('/alliance/91002');
    await visible(page.getByRole('heading',{name:'Harbor Council',exact:true}));
    await page.getByRole('tab',{name:'Wars'}).click();
    await visible(region.getByRole('button',{name:'Find counters for Alder Reach'}));
    await emulation.detach();
    console.log('PASS current/group/history comparison, exact war entry and counter return, historical alert continuation, narrow and global entry, public alliance and guild switch');
}
