import assert from 'node:assert/strict';
import { pack, unpack } from 'msgpackr';

export async function checkMemberOverview({ page, origin, reset, go, visible, shot, api }) {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    const overview = page.getByRole('region', { name: 'Member overview' });
    const openMember = async () => {
        const entry = page.getByRole('link', { name: 'Member Overview', exact: true }).first();
        if (!(await entry.isVisible())) await page.getByRole('button', { name: 'Member', exact: true }).click();
        await entry.click();
        await visible(overview);
    };
    await reset('member');
    await openMember();
    await visible(overview.getByRole('heading', { name: 'Alder Reach' }));
    await visible(overview.getByText('3 unread messages', { exact: true }));
    await visible(overview.getByText('Buy spies', { exact: true }));
    await visible(overview.getByText('· 20 spies', { exact: true }));
    await visible(overview.getByText('$12,850,000', { exact: true }));
    const defense = overview.getByRole('button', { name: 'Select war with Iron Shoals' });
    const offense = overview.getByRole('button', { name: 'Select war with Stillwater' });
    await visible(defense);
    assert.equal(await defense.getAttribute('aria-pressed'), 'true');
    await visible(overview.getByRole('button', { name: 'Request blockade help' }));
    assert.equal(await overview.getByRole('link', { name: 'Buy spies in P&W', exact: true }).getAttribute('href'), 'https://politicsandwar.com/nation/military/spies/');
    await shot('member-active-desktop');
    // The regular walkthrough uses touch at every viewport. Inspect the same
    // composed page with desktop input geometry before restoring touch.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const desktopGeometry = await overview.evaluate(el => {
        const scan = el.querySelector('[aria-label="Active wars"]');
        const selected = el.querySelector('[aria-label^="Selected fight with"]');
        const military = el.querySelector('[aria-label="Military and recruitment"]');
        const bounds = e => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), height: Math.round(r.height) }; };
        return { fine: matchMedia('(pointer: fine)').matches, scan: bounds(scan), selected: bounds(selected), military: bounds(military) };
    });
    console.log('Member desktop geometry:', JSON.stringify(desktopGeometry));
    assert.equal(desktopGeometry.fine, true);
    await shot('member-active-fine-pointer');
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await cdp.detach();
    await offense.click();
    await visible(overview.getByRole('button', { name: 'Estimate attack on Stillwater' }));
    await shot('member-selected-fight');
    await defense.click();
    await page.setViewportSize({width:1024,height:900});
    await page.evaluate(() => window.scrollTo(0,0));
    await shot('member-active-medium');
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => window.scrollTo(0,0));
    await shot('member-active-phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await offense.tap();
    await visible(overview.getByRole('button', { name: 'Estimate attack on Stillwater' }));
    await shot('member-selected-phone');
    await overview.getByRole('button', {name:'Back to fights'}).tap();
    await defense.tap();
    await visible(overview.getByRole('button', { name: 'Estimate attack on Iron Shoals' }));
    await page.setViewportSize({width:320,height:760});
    await page.evaluate(() => window.scrollTo(0,0));
    await shot('member-active-320');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

    await checkFiveFightScan({ page, origin, visible, shot });

    await page.setViewportSize({width:1440,height:900});
    await reset('officer');
    await openMember();
    await visible(overview.getByRole('heading', { name: 'Northglass' }));
    await visible(overview.getByText('You currently have no wars', { exact: true }));
    await visible(overview.getByText('$35,200,000', { exact: true }));
    await visible(overview.getByText('No audit issues reported', { exact: true }));
    assert.equal(await overview.getByRole('region', { name: 'Your wars' }).count(), 0);
    await shot('member-quiet-desktop');
    // On both pointer modes the compact count has an exact, copyable inspection.
    const quietCdp = await page.context().newCDPSession(page);
    await quietCdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const soldiers = overview.getByRole('button', { name: /^Soldiers: .*capacity, inspect$/ });
    await soldiers.hover();
    await visible(page.getByRole('tooltip').filter({ hasText: 'Soldiers:' }));
    await soldiers.focus();
    await soldiers.press('Enter');
    const inventory = page.getByRole('dialog', { name: 'Soldiers inventory' });
    await visible(inventory);
    await shot('member-military-inspection-desktop');
    await inventory.getByRole('button', { name: 'Copy soldiers count' }).click();
    await page.waitForFunction(async () => await navigator.clipboard.readText() === '240000');
    await page.keyboard.press('Escape');
    assert.equal(await soldiers.evaluate(el => el === document.activeElement), true);
    await quietCdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await quietCdp.detach();
    await overview.getByRole('button', { name: 'My military & wars' }).click();
    await visible(overview.getByRole('button', { name: 'Est. daily buys' }));
    await overview.getByRole('button', { name: 'Est. daily buys' }).click();
    await visible(overview.getByText('Est. buys left', { exact: true }));
    await overview.getByRole('button', { name: 'Hide military details' }).click();
    await overview.getByRole('button', { name: 'My stockpile' }).click();
    const command = page.getByRole('dialog');
    await visible(command);
    await visible(command.getByRole("button", { name: "Run", exact: true }));
    await command.getByText("Syntax & shortcuts", { exact: true }).click();
    await visible(command.getByText(/nation:(92002|Northglass)/i));
    await shot('member-stockpile-command');
    await command.getByRole('button', { name: 'Close', exact: true }).click();
    await command.waitFor({state:'hidden'});
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(() => window.scrollTo(0,0));
    await shot('member-quiet-phone');
    const allResources = overview.getByRole('button', { name: 'All resources' });
    await allResources.tap();
    const deposits = page.getByRole('dialog', { name: 'All deposit resources' });
    await visible(deposits.getByText('Steel', { exact: false }));
    await visible(deposits.getByRole('button', { name: 'Copy deposit balance amounts' }));
    assert.equal(await deposits.getByRole('button', { name: 'Copy deposit balance amounts' }).isEnabled(), true);
    await shot('member-deposits-inspection-phone');
    await deposits.getByRole('button', { name: 'Copy deposit balance amounts' }).tap();
    await page.waitForFunction(async () => /(?:^|[,{])money=35200000[,}]/.test(await navigator.clipboard.readText()));
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /(?:^|[,{])steel=3500[,}]/);
    await page.keyboard.press('Escape');
    await soldiers.tap();
    await visible(inventory.getByRole('button', { name: 'Copy soldiers count' }));
    await shot('member-military-inspection-phone');
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:320,height:760});
    await allResources.tap();
    await visible(deposits);
    await deposits.getByText('Aluminum', { exact: false }).scrollIntoViewIfNeeded();
    await visible(deposits.getByText('Aluminum', { exact: false }));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await shot('member-deposits-inspection-320');
    await page.keyboard.press('Escape');
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await overview.getByRole('link', { name: 'Find raid targets', exact: true }).tap();
    assert.match(page.url(), /#\/raid(?:\?|$)/);
    await page.setViewportSize({width:1440,height:900});
    await reset('member');
    await openMember();
    await overview.getByRole('link', { name: 'December city grants', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'December city grants' }));
    await shot('member-direct-announcement');
    await page.goBack();
    await visible(overview.getByText('2 unread messages', { exact: true }));
    assert.equal((await api('unread_count')).value, 2);
    await overview.getByRole('link', { name: 'My bank', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'Deposit balance' }));
    await page.goBack();
    await visible(overview.getByText('$12,850,000', { exact: true }));
    console.log('PASS active/blocked and quiet member entry, requirement, recipient read/return, bank return, military expansion, command handoff, narrow raid link');
}

// Add a read-only five-war variant to the normal member session. The backend
// fixture's own subject and all other queries stay intact; the extra opponents
// only exercise scan/selection and bound links, never commands or game actions.
async function checkFiveFightScan({ page, origin, visible, shot }) {
    const query = `${origin}/api/query`;
    const extend = async route => {
        const response = await route.fetch();
        const data = unpack(await response.body());
        const wars = data.results?.find(value => value?.me?.id === 92001 && value.offensives?.length === 1 && value.defensives?.length === 1);
        if (!wars) return route.fulfill({ response });
        const seed = wars.offensives[0];
        const make = (id, name, alliance, fields, battle) => ({
            ...seed, ...battle, id, target: {
                ...seed.target, id: id + 100, nation: name, alliance,
                alliance_id: alliance === 'No alliance' ? 0 : 98200,
                ...fields,
            },
        });
        wars.offensives.push(
            make(98301, 'Harbor Republic', 'North Coast', { soldier:123456, tank:0, aircraft:120, ship:0, missile:3, nuke:0, cities:17 }, { blockade:1, peace:0, att_map:9, def_map:3, att_res:80, def_res:45 }),
            make(98302, 'Unaffiliated', 'No alliance', { soldier:0, tank:1000, aircraft:120, ship:15, missile:0, nuke:0, active_ms:0 }, { blockade:0, peace:-1, att_map:5, def_map:12, att_res:31, def_res:71 }),
        );
        wars.defensives.push(make(98303, 'Island Republic', 'Highland Confederation', { soldier:68765, tank:18000, aircraft:1500, ship:15, missile:0, nuke:2 }, { blockade:0, ac:-1, gc:1, peace:1, att_map:10, def_map:3, att_res:80, def_res:45, att_fortified:true }));
        await route.fulfill({ response, body: pack(data) });
    };
    await page.route(query, extend);
    try {
        await page.setViewportSize({width:390,height:844});
        await page.reload();
        await visible(page.getByText('5 Active Wars', {exact:true}));
        const rows = page.getByRole('button', {name:/Select war with/});
        assert.equal(await rows.count(), 5);
        const defense = page.getByRole('button', {name:'Select war with Iron Shoals'});
        assert.equal(await defense.getAttribute('aria-pressed'), 'true');
        await page.evaluate(() => window.scrollTo(0,0));
        await shot('member-five-focused-phone');
        const scan = page.getByLabel('Active wars', {exact:true});
        await scan.evaluate(el => el.scrollIntoView({block:'start'}));
        await shot('member-five-scan-phone');
        const heights = await rows.evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().height)));
        console.log('Five-fight phone row heights (px):', heights.join(', '));
        const island = page.getByRole('button', {name:'Select war with Island Republic'});
        await island.tap();
        await visible(page.getByRole('button', {name:'Estimate attack on Island Republic'}));
        assert.equal(await page.getByRole('link', {name:'Ground',exact:true}).getAttribute('href'), 'https://politicsandwar.com/nation/war/groundbattle/war=98303');
        await shot('member-five-selected-phone');
        await page.getByRole('button', {name:'Military & recruit'}).tap();
        await visible(page.getByRole('region', {name:'Your military'}));
        await page.getByRole('button', {name:'Selected fight', exact:true}).tap();
        await page.getByRole('button', {name:'Back to fights'}).tap();
        assert.equal(await island.evaluate(el => el === document.activeElement), true);
        await page.setViewportSize({width:320,height:760});
        await scan.evaluate(el => el.scrollIntoView({block:'start'}));
        await shot('member-five-scan-320');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        await page.setViewportSize({width:1440,height:900});
        await scan.evaluate(el => el.scrollIntoView({block:'start'}));
        await shot('member-five-scan-desktop');
    } finally {
        await page.unroute(query, extend);
    }
}
