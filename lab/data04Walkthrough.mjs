import { startLabServer } from './server.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = join('test-results', `data04-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`);
await mkdir(dir, { recursive: true });
console.log('Captures:', dir);
const lab = await startLabServer({ watch: false });
let browser, page;
try {
    browser = await chromium.launch({headless:true,args:['--disable-background-networking','--no-pings','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const context = await browser.newContext({viewport:{width:1440,height:900}, serviceWorkers:'block', permissions:['clipboard-read','clipboard-write'], acceptDownloads:true});
    const blocked = new Set();
    const tableRequests = [];
    await context.route('**/*', route => {
        const origin = new URL(route.request().url()).origin;
        if (origin === lab.origin) return route.continue();
        blocked.add(origin);
        return route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*', route => route.url().startsWith(`ws://127.0.0.1:${lab.port}/`) ? route.connectToServer() : route.close());
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('request', request => {
        const raw = new URLSearchParams(request.postData() ?? '').get('queries');
        if (!raw) return;
        for (const [endpoint, args] of JSON.parse(raw)) {
            if (endpoint === 'table' && args.type === 'DBNation') tableRequests.push(args);
        }
    });
    const visible = locator => locator.first().waitFor({state:'visible'});
    const shot = name => page.screenshot({path:join(dir,name+'.png')});
    const nation = name => page.getByRole('link',{name:'Open '+name+' in Politics & War',exact:true});
    const menu = page.getByRole('button',{name:'Export',exact:true});
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    const copy = async (name, result) => {
        await menu.click();
        await page.getByRole('menuitem',{name,exact:true}).click();
        await visible(page.getByText(result,{exact:true}));
        return clipboard();
    };

    await page.goto(lab.origin+'/__lab');
    await page.getByRole('button',{name:/Rowan/}).click();
    await visible(page.getByRole('heading',{name:'Locutus',exact:true}));
    await visible(page.getByText('Copper Coast | Alliance',{exact:true}));
    const entry = page.getByRole('link',{name:'Members & applicants',exact:true}).first();
    if (!await entry.isVisible()) await page.getByRole('button',{name:'Internal Affairs',exact:true}).click();
    await entry.click();
    await visible(nation('Alder Reach'));
    await page.getByRole('button',{name:/^Applicants 2/}).click();
    await page.getByLabel('Activity',{exact:true}).selectOption('active');
    await visible(nation('Fern Crossing'));
    await page.getByRole('checkbox',{name:'Select Fern Crossing',exact:true}).check();
    await page.getByRole('button',{name:'+ Column',exact:true}).click();
    const picker = page.getByRole('dialog',{name:'Choose DBNation placeholder',exact:true});
    await visible(picker);
    await picker.getByPlaceholder('Search placeholder path, description, or arg name').fill('getaircraft');
    await picker.getByRole('option').filter({hasText:'getaircraft'}).first().click();
    await visible(page.getByRole('columnheader',{name:/aircraft/i}));
    await page.getByRole('button',{name:/^Members\b/}).click();
    await page.getByLabel('Activity',{exact:true}).selectOption('inactive');
    await visible(nation('Low Lantern'));
    await visible(page.getByRole('status').filter({hasText:/1 selected.*1 hidden/}));
    await menu.click();
    await visible(page.getByRole('menuitem',{name:'Copy selected nation URLs',exact:true}));
    await shot('01-desktop-export-menu');
    await page.getByRole('menuitem',{name:'Copy selected nation URLs',exact:true}).click();
    await visible(page.getByText('Copied selection',{exact:true}));
    assert.equal(await clipboard(),'https://politicsandwar.com/nation/id=92101');

    const tsv = await copy('Copy TSV','Copied TSV');
    assert.match(tsv,/Low Lantern/);
    assert.doesNotMatch(tsv,/Fern Crossing/);
    assert.ok(tsv.includes('\t') && tsv.includes('\r\n'));
    const downloadPromise = page.waitForEvent('download');
    await menu.click();
    await page.getByRole('menuitem',{name:'Download TSV',exact:true}).click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(),'data.tsv');
    assert.equal(await readFile(await download.path(),'utf8'),tsv);
    await visible(page.getByText('Download started',{exact:true}));
    await shot('02-desktop-feedback');

    const selectedTsv = await copy('Copy selected TSV','Copied TSV');
    const lines = selectedTsv.split('\r\n');
    assert.equal(lines.length,2);
    assert.match(lines[0],/Aircraft/i);
    assert.match(lines[1],/Fern Crossing/);
    assert.doesNotMatch(selectedTsv,/Low Lantern/);
    const selectedDownloadPromise = page.waitForEvent('download');
    await menu.click();
    await page.getByRole('menuitem',{name:'Download selected TSV',exact:true}).click();
    const selectedDownload = await selectedDownloadPromise;
    assert.equal(await readFile(await selectedDownload.path(),'utf8'),selectedTsv);
    await visible(page.getByText('Download started',{exact:true}));

    await page.setViewportSize({width:390,height:844});
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches),true);
    await menu.click();
    await visible(page.getByRole('menuitem',{name:'Copy CSV',exact:true}));
    await shot('03-touch-export-menu');
    await page.getByRole('menuitem',{name:'Copy CSV',exact:true}).click();
    await visible(page.getByText('Copied CSV',{exact:true}));
    const csv = await clipboard();
    assert.match(csv,/Low Lantern/);
    assert.doesNotMatch(csv,/Fern Crossing/);
    await shot('04-touch-feedback');
    const selectedCsv = await copy('Copy selected CSV','Copied CSV');
    assert.match(selectedCsv,/Aircraft/i);
    assert.match(selectedCsv,/Fern Crossing/);
    assert.doesNotMatch(selectedCsv,/Low Lantern/);
    await shot('05-touch-selected-feedback');
    assert.equal(await page.getByRole('dialog').count(),0);

    // Large comparison, two distinct arguments to the same backend method.
    // Replace unneeded defaults and retain hidden roster/search dependencies.
    await page.setViewportSize({width:1440,height:900});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await page.goto(lab.origin+'/#/nations/'+encodeURIComponent('AA:91003'));
    await visible(nation('Cedar 012'));
    await page.getByRole('checkbox',{name:'Select Cedar 012',exact:true}).check();
    await page.getByRole('button',{name:'Columns',exact:true}).click();
    const editor = page.getByRole('dialog',{name:'Customize columns',exact:true});
    await visible(editor);
    await shot('06a-desktop-composer');
    for (const expression of ['{getcities}','{getscore}','{getleader}','{getposition}','{getactive_m}']) {
        await editor.locator('[data-remove-column="placeholder:'+expression+'"]').click();
    }
    for (const [expression, title] of [['{getunits(unit:aircraft)}','Aircraft units'],['{getunits(unit:tank)}','Tank units']]) {
        await editor.getByLabel('Add column expression').fill(expression+';'+title);
        await editor.getByRole('button',{name:'Add',exact:true}).click();
    }
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await visible(page.getByRole('columnheader',{name:/Aircraft units/i}));
    await visible(page.getByRole('columnheader',{name:/Tank units/i}));
    const latest = tableRequests.filter(args => args.selection_str === 'AA:91003').at(-1);
    assert.ok(latest, 'captured actual projected TABLE request');
    assert.ok(!latest.columns.includes('{getcities}') && !latest.columns.includes('{getscore}'));
    for (const hidden of ['{getnation_id}','{getnation}','{getleader}','{getalliance_id}','{getalliancename}','{getposition}','{getactive_m}','{getvm_turns}']) {
        assert.ok(latest.columns.includes(hidden), hidden);
    }
    assert.ok(latest.columns.includes('{getunits(unit:aircraft)}') && latest.columns.includes('{getunits(unit:tank)}'));
    const beforeExport = tableRequests.length;
    // Leader is hidden yet still searchable; select remains independent from search.
    await page.getByRole('searchbox',{name:'Search roster'}).fill('Orchid Steward');
    await visible(nation('Cedar 477'));
    await nation('Cedar 012').waitFor({state:'hidden'});
    await visible(page.getByRole('status').filter({hasText:/1 selected.*1 hidden/}));
    const exact = await copy('Copy selected TSV','Copied TSV');
    const [header, checked] = exact.split('\r\n').map(line => line.split('\t'));
    assert.equal(exact.split('\r\n').length,2);
    assert.equal(checked[header.indexOf('Aircraft units')],'517');
    assert.equal(checked[header.indexOf('Tank units')],'2167');
    assert.equal(checked[header.indexOf('Nation')],'Cedar 012');
    assert.equal(tableRequests.length,beforeExport,'selection and export must not re-query roster');
    await shot('06-large-projected-selection');
    await page.getByRole('button',{name:'Review selection',exact:true}).click();
    await visible(nation('Cedar 012'));
    await shot('07-large-projected-review');
    // Change a real measure from the phone, then return to the checked roster.
    await page.setViewportSize({width:390,height:844});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await page.getByRole('button',{name:'Columns',exact:true}).click();
    await visible(editor);
    await editor.getByRole('button',{name:'Edit column Tank units',exact:true}).click();
    const edit = editor.getByRole('form',{name:'Edit column'});
    await shot('08-touch-composer');
    await edit.getByRole('button',{name:'Choose…',exact:true}).click();
    await visible(picker);
    await picker.getByPlaceholder('Search placeholder path, description, or arg name').fill('getcities');
    await picker.getByRole('option').filter({hasText:'getcities'}).first().click();
    await edit.getByLabel('Column heading (alias)').fill('Cities');
    await edit.getByRole('button',{name:'← Earlier'}).click();
    await edit.getByRole('button',{name:'Save column',exact:true}).click();
    await shot('09-touch-reordered');
    await editor.getByRole('button',{name:'Save',exact:true}).click();
    await visible(page.getByRole('columnheader',{name:/Cities/i}));
    assert.equal(await page.getByRole('columnheader',{name:/Tank units/i}).count(),0);
    assert.ok(await page.getByRole('checkbox',{name:'Select Cedar 012',exact:true}).isChecked());
    const updated = await copy('Copy selected TSV','Copied TSV');
    assert.match(updated.split('\r\n')[0],/Nation\tCities\tAircraft units/);
    console.log('PASS touch typed replace/rename/reorder, exact selected export and checked result continuity');
    assert.equal(blocked.size,0);
    console.log('PASS normal roster entry; hidden checked identity and data with committed aircraft, distinct filtered rows, TSV clipboard/download equality, narrow copy, and 512-row argument-keyed projection/hidden search.');
} catch (error) {
    if(page) await page.screenshot({path:join(dir,'failure.png')}).catch(()=>{});
    throw error;
} finally {
    await browser?.close();
    await lab.close();
}
