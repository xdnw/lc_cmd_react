import assert from 'node:assert/strict';

export async function checkWarCost({ page, go, reset, visible, shot }) {
    await reset('officer');
    const emulation = await page.context().newCDPSession(page);
    await emulation.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    const homeAlliance = page.getByRole('link', {name:'Your alliance: Copper Coast', exact:true});
    await visible(homeAlliance);
    await homeAlliance.click();
    await page.getByRole('tab',{name:'Wars'}).click();
    const region = page.getByRole('region',{name:'Wars'});
    await region.getByRole('button',{name:'War lookup',exact:true}).click();
    const lookup = page.getByRole('region',{name:'Find a war'});
    const costs = lookup.getByRole('region',{name:'War costs'});
    const requests = [];
    const listener = r => {
        if (decodeURIComponent(new URL(r.url()).pathname).replaceAll('/',' ').includes('sse stats_war warcost')) requests.push(new URL(r.url()).searchParams);
    };
    page.on('request',listener);
    async function find(id) {
        await lookup.getByRole('textbox',{name:'War URL or ID'}).fill('https://politicsandwar.com/nation/war/timeline/war='+id);
        await lookup.getByRole('button',{name:'Find war',exact:true}).click();
        await visible(lookup.getByRole('link',{name:'War #'+id}));
    }
    await find(93002);
    assert.equal(requests.length,0,'Pasting a war URL must not run its cost command.');
    await costs.getByRole('button',{name:'War costs',exact:true}).click();
    await visible(costs.getByText('$820,000',{exact:true}));
    await visible(costs.getByText('$560,000',{exact:true}));
    await visible(costs.getByText('Alder Reach',{exact:true}));
    await visible(costs.getByText(/Copper Coast.*deposit balance/));
    const reimburse = costs.getByRole('button',{name:'Reimburse',exact:true});
    await visible(reimburse);
    assert.equal(requests.length,1);
    assert.equal(requests[0].get('war'),'93002');
    assert.equal(requests[0].has('reimburse'),false);
    await shot('chosen-war-review-desktop');
    await costs.getByText('Loss breakdown',{exact:true}).click();
    await visible(costs.getByRole('region',{name:'War loss breakdown'}));
    await shot('chosen-war-breakdown-desktop');
    await costs.getByText('Loss breakdown',{exact:true}).click();
    // Replacing the selected war must dispose of the previous offer.
    await find(93090);
    assert.equal(await costs.getByRole('button',{name:'Reimburse',exact:true}).count(),0);
    await find(93002);
    await costs.getByRole('button',{name:'War costs',exact:true}).click();
    await visible(reimburse);
    await page.setViewportSize({width:390,height:844});
    await emulation.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await shot('chosen-war-review-narrow');
    await reimburse.tap();
    await visible(costs.getByText(/Total added:/));
    await visible(costs.getByRole('status').filter({hasText:'Already reimbursed'}));
    const mutations = requests.filter(params=>params.get('reimburse')==='true');
    assert.equal(mutations.length,1);
    assert.equal(mutations[0].get('war'),'93002');
    assert.equal(mutations[0].has('force'),false);
    assert.equal(requests.filter(params=>!params.has('reimburse')).length,3);
    assert.equal(await reimburse.count(),0);
    await shot('chosen-war-credit-narrow');
    await costs.getByRole('button',{name:'Refresh war costs'}).tap();
    await visible(costs.getByText(/Already reimbursed:/));
    assert.equal(await reimburse.count(),0);
    await find(93090);
    await costs.getByRole('button',{name:'War costs',exact:true}).tap();
    await visible(costs.getByText('$820,000',{exact:true}));
    assert.equal(await reimburse.count(),0);
    await shot('chosen-war-old-narrow');
    await lookup.getByRole('button',{name:'Close war lookup'}).tap();
    await visible(region.getByRole('button',{name:'War lookup',exact:true}));
    await emulation.detach();
    // Member: same actual war and cost report, no Econ credit action.
    await page.setViewportSize({width:1440,height:900});
    await reset('member');
    const finder = page.getByRole('link',{name:'War targets',exact:true});
    if (!(await finder.isVisible())) await page.getByRole('button',{name:'War',exact:true}).click();
    await finder.click();
    await page.getByRole('button',{name:'War lookup',exact:true}).click();
    await find(93002);
    await costs.getByRole('button',{name:'War costs',exact:true}).click();
    await visible(costs.getByText('$560,000',{exact:true}));
    assert.equal(await reimburse.count(),0);
    assert.equal(requests.filter(params=>params.get('reimburse')==='true').length,1);
    await shot('chosen-war-member-read');
    page.off('request',listener);
    console.log('PASS exact-war costs, changed war discards offer, actual reimbursement and readback, old war and member read-only paths');
}
