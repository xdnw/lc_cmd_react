import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startLabServer } from './server.mjs';

process.env.LAB_ALLIANCE_PERIOD = "1";
const { origin, port, close } = await startLabServer();
const runDir = join('test-results', `lab-alliance-directory-${Date.now()}-${process.pid}`);
await mkdir(runDir, { recursive: true });
let browser, page;
try {
    browser = await chromium.launch({ headless: true,
        args: ['--disable-background-networking', '--no-pings', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const open = async (touch = false) => {
        const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: touch, serviceWorkers: 'block' });
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort('blockedbyclient'));
        await context.routeWebSocket('**/*', route => route.url().startsWith(`ws://127.0.0.1:${port}/`) ? route.connectToServer() : route.close());
        const p = await context.newPage();
        p.setDefaultTimeout(20000);
        p.setDefaultNavigationTimeout(90000);
        p.on('pageerror', error => console.warn('[page error]', error.message));
        return p;
    };
    const visible = locator => locator.first().waitFor({ state: 'visible' });
    const shot = name => page.screenshot({ path: join(runDir, name + '.png') });
    const region = () => page.getByRole('region', { name: 'Alliance directory' });
    const search = () => region().getByRole('searchbox');
    const entry = () => page.locator('main').getByRole('link', { name: /^Alliances/ });
    const directoryReads = [];
    const deepReads = [];
    const populationReads = [];
    const populationLinks = [
        [/^\d+ Members$/, "#position>1,#vm_turns=0", "Members (excluding VM)", "Alder Reach"],
        [/^\d+ Applicants$/, "#position=1", "Applicants", "Fern Crossing"],
        [/^\d+ Taxable$/, "#isTaxable", "Taxable nations", "Northglass"],
        [/^Gray nations excluding vacation mode:/, "#color=gray,#vm_turns=0", "Gray nations (non-VM)", null],
        [/^Gray nations active within 5 days:/, "#color=gray,#vm_turns=0,#active_m<7200", "Active gray nations (<5d)", null],
        [/^Nations under 10 cities with free offensive slots/, "#cities<10,#FreeOffensiveSlots>0,(#color!=beige|#isblockaded=0)", "Under 10 cities · free offensive slots", "Fern Crossing"],
    ];
    const visitPopulation = async (index, touch = false) => {
        const [label, predicate, heading, nation] = populationLinks[index];
        const selector = "AA:91001," + predicate;
        await page.getByRole('link', {name:label}).first()[touch ? 'tap' : 'click']();
        await visible(page.getByRole('heading',{name:heading,exact:true}));
        assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)), "/nations/" + selector);
        const comparison = page.getByRole('region',{name:'Nation comparison'});
        await visible(comparison);
        assert.ok(populationReads.some(args => args.selection_str === selector && args.columns.includes('{getnation_id}')), "exact bounded roster request: " + selector);
        const back = page.getByRole('link',{name:'Back to Copper Coast',exact:true});
        await visible(back);
        if (nation) {
            await visible(comparison.getByRole('link',{name:nation,exact:true}));
            if (index === 0 && !touch) {
                const search = comparison.getByRole('searchbox');
                await search.fill(nation);
                await visible(comparison.getByRole('link',{name:nation,exact:true}));
                await search.fill('');
            }
        } else {
            await visible(comparison.getByText('No nations match this selection.',{exact:true}));
        }
        assert.equal(await page.getByRole('button',{name:'Member access',exact:true}).count(),0);
        if (index === 0 || index === 5) await shot((touch?'touch':'desktop')+'-profile-population-'+index);
        // Exercise the explicit return once, while restoring the original
        // navigation stack for the surrounding directory walkthrough.
        if (index === 1) {
            await back[touch?'tap':'click']();
            await visible(metricPanel());
            await page.goBack();
            await visible(page.getByRole('heading',{name:heading,exact:true}));
        }
        await page.goBack();
        await visible(metricPanel());
    };
    const metricPanel = () => page.locator('[aria-label="Alliance metrics"]');
    const selection = name => region().getByRole('checkbox', {name: new RegExp('^(Select|Deselect) ' + name + '$')});
    const comparisonArgs = request => {
        const form = new URLSearchParams(request.postData() ?? '');
        if (request.url().includes('/api/metric_compare_by_turn')) return Object.fromEntries(form);
        if (!request.url().includes('/api/query') || !form.has('queries')) return null;
        return JSON.parse(form.get('queries')).find(([key]) => key === 'metric_compare_by_turn')?.[1] ?? null;
    };
    const compare = async (label, expectedMetric, touch = false) => {
        await region().getByRole('button', {name:'Compare', exact:true})[touch ? "tap" : "click"]();
        const requested = page.waitForRequest(request => comparisonArgs(request) !== null);
        await page.getByRole('menuitem',{name:label,exact:true})[touch ? 'tap' : 'click']();
        const args = comparisonArgs(await requested);
        assert.equal(args.metric, expectedMetric);
        assert.equal(args.start, '30d');
        assert.deepEqual(args.alliances.split(',').map(id => Number(id.replace(/^AA:/i,''))).sort((a,b)=>a-b), [91001, 91002]);
    };
    const comparePeriod = async (label, expression, touch = false) => {
        await region().getByRole('button', {name:'Compare', exact:true})[touch ? "tap" : "click"]();
        await visible(page.getByRole('menuitem',{name:'City Tier Change',exact:true}));
        await visible(page.getByRole('menuitem',{name:'City tiers…',exact:true}));
        await shot((touch?'touch':'desktop')+'-period-choices');
        const matching = request => {
            const form = new URLSearchParams(request.postData() ?? '');
            const entries = form.has('queries') ? JSON.parse(form.get('queries')) : [];
            return entries.find(([name, params]) => name === 'table' && params.type === 'DBAlliance'
                && params.columns?.some(column => column.includes(expression)))?.[1];
        };
        const requested = page.waitForRequest(request => !!matching(request));
        await page.getByRole('menuitem',{name:label,exact:true})[touch?'tap':'click']();
        const args = matching(await requested);
        assert.equal(args.selection_str,'AA:91001,AA:91002');
        const query = new URLSearchParams(new URL(page.url()).hash.split('?')[1]);
        assert.equal(query.get('sel'),args.selection_str);
        assert.deepEqual(args.columns,query.getAll('col').map(column=>column.split(';')[0]));
        await visible(page.getByRole('button',{name:`Edit ${label} period`}));
        await visible(page.getByRole('link',{name:'Copper Coast',exact:true}));
        await visible(page.getByRole('link',{name:'Harbor Council',exact:true}));
        assert.equal(await page.getByRole('link',{name:'Quiet Harbor',exact:true}).count(),0);
        await visible(page.getByRole('button',{name:'Edit Table',exact:true}));
        await shot((touch?'touch':'desktop')+'-selected-'+label.toLowerCase().replaceAll(' ','-'));
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    };
    const returnLink = () => page.locator('main').getByRole('link', {name:'Back to selection',exact:true}).filter({visible:true});
    const observe = p => p.on('request', request => {
        const endpoint = new URL(request.url()).pathname.split('/').at(-1);
        if (['metric_compare_by_turn','comparetierstats','alliancestats','allianceattributeranking','alliancelootranking','producerranking','warcostranking','command'].includes(endpoint)) deepReads.push(endpoint);
        if (!request.url().includes('/api/query')) return;
        const queries = new URLSearchParams(request.postData() ?? '').get('queries');
        if (!queries) return;
        const entries = JSON.parse(queries);
        for (const [name, params] of entries) if (name === 'table' && params?.type === 'DBNation' && typeof params.selection_str === 'string') populationReads.push(params);
        for (const [name] of entries) if (['metric_compare_by_turn','comparetierstats','alliancestats','allianceattributeranking','alliancelootranking','producerranking','warcostranking','command'].includes(name)) deepReads.push(name);
        const directory = entries.find(([name, params]) => name === 'table' && params.type === 'DBAlliance' && params.selection_str === '*');
        if (directory) directoryReads.push(directory[1]);
    });
    page = await open();
    observe(page);
    await page.goto(origin + '/');
    await visible(page.getByRole('heading', { name: 'Locutus', exact: true }));
    await visible(entry());
    assert.equal(directoryReads.length, 0);
    await entry().click();
    await visible(region());
    await visible(search());
    assert.equal(directoryReads.length, 1);
    assert.equal(directoryReads[0].columns.length, 6);
    await shot('desktop-directory');
    await search().fill('HC');
    await visible(region().getByRole('link', { name: 'Harbor Council', exact: true }));
    await search().fill('https://politicsandwar.com/alliance/id=91001');
    await visible(region().getByRole('link', { name: 'Copper Coast', exact: true }));
    assert.equal(directoryReads.length, 1);
    await shot('desktop-search');
    const publicMembers = region().getByRole('link', { name: /View \d+ members of Copper Coast/ });
    await publicMembers.click();
    await visible(page.getByRole('heading', {name:'Members (excluding VM)', exact:true}));
    await visible(page.getByRole('link', {name:/Alder Reach/}));
    await shot('guest-member-roster');
    await page.goBack();
    await visible(region());
    assert.equal(await search().inputValue(), 'https://politicsandwar.com/alliance/id=91001');
    // Check real IDs across different search results. The hidden checked alliance
    // still belongs to the comparison; the exact original selection survives return.
    const beforeMetrics = deepReads.length;
    await region().getByRole('link', {name:'Copper Coast', exact:true}).click();
    await visible(metricPanel());
    await visible(metricPanel().getByRole('button',{name:'Inspect estimated bank stockpile'}));
    await shot('desktop-alliance-metrics');
    assert.equal(deepReads.length,beforeMetrics,'overview must not load chart/rank/commands');
    await metricPanel().getByRole('button',{name:'Inspect estimated bank stockpile'}).click();
    const resources = page.getByRole('dialog',{name:'Estimated bank resources'});
    await visible(resources.getByText('1,250.75',{exact:true}));
    await visible(resources.getByRole('button',{name:'Copy resource amounts'}));
    await shot('desktop-alliance-stockpile');
    assert.equal(deepReads.length,beforeMetrics,'resource inspection should be local');
    await page.keyboard.press('Escape');
    await metricPanel().getByRole('link',{name:'Cities history · 30 days'}).click();
    await visible(page.getByRole('heading',{name:'Cities by alliance',exact:true}));
    await visible(page.getByRole('button',{name:/Copper Coast: .*hide series/i}));
    await visible(page.getByRole('link',{name:'Back to Copper Coast'}));
    await shot('desktop-alliance-city-history');
    await page.getByRole('link',{name:'Back to Copper Coast'}).click();
    await visible(metricPanel());
    await page.goBack();
    await visible(page.getByRole('heading',{name:'Cities by alliance',exact:true}));
    await page.goBack();
    await visible(metricPanel());
    await page.goBack();
    await visible(region());
    assert.equal(await search().inputValue(), 'https://politicsandwar.com/alliance/id=91001');
    await selection('Copper Coast').check();
    await search().fill('Harbor Council');
    await visible(selection('Harbor Council'));
    await selection('Harbor Council').check();
    await visible(region().getByRole('status').filter({hasText:'2 selected'}));
    await shot('desktop-checked-filtered');
    await region().getByRole('button',{name:'Review selection'}).click();
    await visible(selection('Copper Coast'));
    assert.equal(await selection('Copper Coast').isChecked(),true);
    assert.equal(await selection('Harbor Council').isChecked(),true);
    await shot('desktop-selected-comparison');
    await compare('Cities over time','CITY');
    await visible(page.getByRole('heading',{name:'Cities by alliance',exact:true}));
    await visible(page.getByRole('button',{name:/Copper Coast: .*hide series/i}));
    await visible(page.getByRole('button',{name:/Harbor Council: .*hide series/i}));
    await shot('desktop-city-history');
    await page.goBack();
    await visible(region());
    assert.equal(await selection('Copper Coast').isChecked(),true);
    assert.equal(await selection('Harbor Council').isChecked(),true);
    await region().getByRole('button',{name:'Back to alliances'}).click();
    assert.equal(await search().inputValue(),'Harbor Council');
    for (const [label, expression] of [['Asset Change','getnetassetvalue(asset: *'],['City Growth','getboughtassetcount('],['Membership Changes','getmembershipchangeuniquenationsbyreason(']]) {
        await comparePeriod(label,expression);
        await returnLink().click();
        await visible(region());
        assert.equal(await search().inputValue(),'Harbor Council');
        assert.equal(await selection('Harbor Council').isChecked(),true);
    }
    await compare('Score over time','SCORE');
    await visible(page.getByRole('heading',{name:'Score by alliance',exact:true}));
    await visible(returnLink());
    await page.getByRole('link',{name:'Edit',exact:true}).click();
    await visible(page.getByRole('button',{name:'Remove Copper Coast',exact:true}));
    await visible(page.getByRole('button',{name:'Remove Harbor Council',exact:true}));
    assert.equal(await page.getByLabel('Period',{exact:true}).inputValue(),'30d');
    assert.equal(await page.getByRole('status').filter({hasText:'Unapplied changes'}).count(),0);
    await shot('desktop-edit-selected');
    await returnLink().click();
    await visible(region());
    assert.equal(await search().inputValue(),'Harbor Council');
    assert.equal(await selection('Harbor Council').isChecked(),true);
    await region().getByRole('button',{name:'Review selection'}).click();
    assert.equal(await selection('Copper Coast').isChecked(),true);
    await region().getByRole('button',{name:'Clear',exact:true}).click();
    assert.equal(await region().getByRole('button',{name:'Compare',exact:true}).count(),0);
    await page.context().close();

    page = await open(true);
    observe(page);
    await page.goto(origin + '/__lab');
    await page.getByRole('button', { name: /Rowan/ }).click();
    await visible(entry());
    await entry().tap();
    await visible(search());
    await shot('touch-directory');
    await search().fill('Copper Coast');
    await visible(region().getByRole('link', { name: 'Copper Coast', exact: true }));
    await shot('touch-search');
    await region().getByRole('link', { name: 'Copper Coast', exact: true }).tap();
    await visible(page.getByRole('heading', { name: 'Copper Coast', exact: true }));
    await shot('touch-alliance-profile');
    await visible(metricPanel().getByRole('button',{name:'Inspect estimated bank stockpile'}));
    await metricPanel().getByRole('button',{name:'Inspect estimated bank stockpile'}).tap();
    await visible(page.getByRole('dialog',{name:'Estimated bank resources'}).getByText('1,250.75',{exact:true}));
    await shot('touch-alliance-stockpile');
    await page.getByRole('heading',{name:'Copper Coast',exact:true}).tap();
    await metricPanel().getByRole('link',{name:'Cities alliance ranking'}).tap();
    await visible(page.getByRole('link',{name:'Back to Copper Coast'}));
    await shot('touch-alliance-city-rank');
    await page.getByRole('link',{name:'Edit',exact:true}).tap();
    await visible(page.getByRole('link',{name:'Back to Copper Coast'}));
    await page.getByRole('link',{name:'Back to Copper Coast'}).tap();
    await visible(metricPanel());
    const beforeCommand = deepReads.length;
    await metricPanel().getByRole('button',{name:'Revenue details'}).tap();
    await page.getByRole('menuitem',{name:'Resource revenue'}).tap();
    await visible(page.getByRole('dialog',{name:'/alliance revenue',exact:true}));
    assert.equal(deepReads.length,beforeCommand,'opening command choices is not execution');
    await shot('touch-alliance-revenue-editor');
    await page.keyboard.press('Escape');
    await visible(metricPanel());
    // Return to directory via existing history.
    for (let n = 0; n < 5 && !page.url().includes('/alliances'); ++n) await page.goBack();
    await visible(region());
    assert.equal(await search().inputValue(), 'Copper Coast');
    await search().fill('Harbor Council');
    await region().getByRole('link',{name:'Harbor Council',exact:true}).tap();
    await visible(metricPanel());
    assert.equal(await metricPanel().getByRole('button',{name:'Inspect estimated bank stockpile'}).count(),0);
    assert.match(await metricPanel().getByText('Bank stockpile (est.)',{exact:true}).locator('..').innerText(),/—/);
    await shot('touch-alliance-missing-stockpile');
    await page.goBack();
    await visible(region());
    await search().fill('Copper Coast');
    await selection('Copper Coast').tap();
    assert.equal(await selection('Copper Coast').isChecked(),true);
    await search().fill('Harbor Council');
    await visible(selection('Harbor Council'));
    await selection('Harbor Council').tap();
    assert.equal(await selection('Harbor Council').isChecked(),true);
    await region().getByRole('button',{name:'Review selection'}).tap();
    await shot('touch-checked-comparison');
    await compare('Aircraft capacity %','AIRCRAFT_PCT',true);
    await visible(page.getByRole('heading',{name:'Aircraft capacity % by alliance',exact:true}));
    await visible(page.getByRole('button',{name:/Copper Coast: .*hide series/i}));
    await visible(page.getByRole('button',{name:/Harbor Council: .*hide series/i}));
    await shot('touch-aircraft-history');
    // Reload the chart to evict the kept-alive directory; the explicit return
    // link still restores both IDs, without putting return data in chart args.
    await page.reload();
    await visible(returnLink());
    await returnLink().tap();
    await visible(region());
    await region().getByRole('button',{name:'Review selection'}).tap();
    assert.equal(await selection('Copper Coast').isChecked(),true);
    assert.equal(await selection('Harbor Council').isChecked(),true);
    await comparePeriod('Retained Investment','geteffectivespendingvalue(',true);
    await page.reload();
    await visible(returnLink());
    await returnLink().tap();
    await visible(region());
    await region().getByRole('button',{name:'Review selection'}).tap();
    assert.equal(await selection('Copper Coast').isChecked(),true);
    assert.equal(await selection('Harbor Council').isChecked(),true);
    await region().getByRole('button',{name:'Compare',exact:true}).tap();
    await page.getByRole('menuitem',{name:'Choose measure & period…',exact:true}).tap();
    await visible(page.getByRole('button',{name:'Remove Copper Coast',exact:true}));
    await visible(page.getByRole('button',{name:'Remove Harbor Council',exact:true}));
    await shot('touch-custom-compare');
    // A full set of six separate result routes can exceed the recent-page
    // cache. Exercise profile continuation independently of directory history.
    await page.context().close();
    const openPopulationProfile = async touch => {
        page = await open(touch);
        observe(page);
        await page.goto(origin + (touch ? '/__lab' : '/'));
        if (touch) await page.getByRole('button', {name:/Rowan/}).click();
        await visible(entry());
        await entry()[touch?'tap':'click']();
        await visible(search());
        await search().fill('Copper Coast');
        await region().getByRole('link',{name:'Copper Coast',exact:true})[touch?'tap':'click']();
        await visible(metricPanel());
    };
    await openPopulationProfile(false);
    for (let index = 0; index < populationLinks.length; ++index) await visitPopulation(index);
    await page.context().close();
    await openPopulationProfile(true);
    await visitPopulation(1, true);
    await visitPopulation(5, true);
    // Actual query-backed directory customization with an already selected alliance.
    await page.context().close();
    page = await open(false);
    observe(page);
    await page.goto(origin + '/');
    await visible(entry());
    await entry().click();
    await visible(search());
    await selection('Copper Coast').check();
    const add = page.getByRole('button',{name:'+ Column',exact:true});
    await add.click();
    const picker = page.getByRole('dialog',{name:'Choose DBAlliance placeholder'});
    await picker.getByPlaceholder('Search placeholder path, description, or arg name').fill('getrevenueconverted');
    await picker.getByRole('option').filter({hasText:'getrevenueconverted'}).first().click();
    await visible(region().getByRole('columnheader',{name:/revenueconverted/i}));
    assert.equal(await selection('Copper Coast').isChecked(),true);
    await region().getByRole('columnheader',{name:/revenueconverted/i}).getByRole('button',{name:/Edit column/}).click();
    const edit = page.getByRole('dialog',{name:/Edit column:/});
    await edit.getByLabel('Expression').fill('{getcostconverted}');
    await edit.getByLabel('Column heading (alias)').fill('Cost');
    await edit.getByRole('button',{name:'Save column'}).click();
    await visible(region().getByRole('columnheader',{name:/Cost/}));
    assert.equal(await selection('Copper Coast').isChecked(),true);
    assert.ok(directoryReads.at(-1).columns.includes('{getcostconverted}'));
    assert.ok(directoryReads.at(-1).columns.includes('{getid}'));
    await shot('desktop-directory-projection');
    console.log('PASS profile counts and subsets: six exact public selectors, named rosters, comparison and return; also signed-in touch.');
    console.log('PASS Home -> real alliance directory (no Home fetch), guest roster, local name/acronym/URL search, signed-in touch profile, exact checked-set history, editor, and return including reload.');
    console.log('Captures: ' + runDir);
} catch (error) {
    console.error('Directory walkthrough failed:', page?.url(), error, '\nCaptures: ' + runDir);
    if (page) {
        console.error((await page.locator('body').innerText()).slice(0, 1800));
        await page.screenshot({ path: join(runDir, 'failure.png') }).catch(() => {});
    }
    throw error;
} finally {
    await browser?.close();
    await close();
}
