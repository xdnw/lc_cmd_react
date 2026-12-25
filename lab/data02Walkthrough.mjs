import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Use the real builder and the normal lab transport. Seed a supported shared
// query through the same URL an officer can share, then edit with the real UI.
export async function checkData02({ page, go, visible, shot }) {
    const entry = page.getByRole('link', { name: /Tables|Table Builder/i }).first();
    await entry.click();
    const ready = async () => {
        // Vite may invalidate its cold dependency cache while the lazy route loads.
        // Only retry that lab startup error, before making any editor changes.
        const button = page.getByRole('button', { name: 'Generate Table' });
        try { await button.waitFor({ timeout: 7000 }); }
        catch (error) {
            if (!await page.getByText('This app tab is out of sync with the latest deploy.').isVisible()) throw error;
            await page.reload();
            await visible(button);
        }
    };
    await ready();
    const cols = ['{getnation}', '{getcities}', '{getposition}', '{getleader}'];
    const params = new URLSearchParams({ type: 'DBNation', sel: 'AA:91001' });
    ['Nation', 'Cities', 'Position', 'Leader'].forEach((title, i) => params.append('col', cols[i] + ';' + title));
    params.append('sort', '2;asc'); params.append('sort', '1;desc');
    await go('/custom_table?' + encodeURIComponent(params.toString()));
    await page.reload();
    await ready();
    const table = page.getByRole('table').last();
    const generate = () => page.getByRole('button', { name: 'Generate Table' }).click();
    const composer = page.getByRole('region', { name: 'Table composer' });
    const columns = async () => {
        if (!await composer.isVisible()) await page.getByRole('button', { name: /^Columns \d+$/ }).click();
        await visible(composer.getByLabel('Add column expression'));
    };
    const population = async () => {
        if (!await composer.isVisible()) await page.getByRole('button', { name: 'Edit population' }).click();
        await visible(composer.getByRole('group', { name: 'Population selector' }).locator('input').first());
    };
    const expression = async () => {
        await visible(composer.getByRole('group', { name: 'Population selector' }).locator('input').first());
    };
    const setPopulation = async (from, to) => {
        await population();
        await page.locator(`input[value="${from}"]:visible`).fill(to);
        await page.keyboard.press('Tab');
    };
    const expert = async () => visible(composer.getByLabel('Add column expression'));
    const heads = async () => (await table.locator('thead th').allTextContents()).map(s => s.trim());
    // Shared numeric cells abbreviate in the grid; their inspection trigger carries the exact value.
    const records = async () => table.locator('tbody tr').evaluateAll(rows => rows.map(r => [...r.querySelectorAll('td')].map(c => {
        const exact = c.querySelector('button[title]')?.title;
        return exact && /^-?[\d,.]+$/.test(exact) ? exact : c.innerText.trim();
    })).filter(row => row.length >= 4));
    const exportRows = async () => {
        await page.getByRole('button', { name: 'Export' }).click();
        const promise = page.waitForEvent('download');
        await page.getByRole('menuitem', { name: 'Download TSV', exact: true }).click();
        const file = await promise;
        const [header,...rows] = (await readFile(await file.path(),'utf8')).trimEnd().split(/\r?\n/).map(line=>line.split('\t'));
        return rows.map(row=>Object.fromEntries(header.map((name,i)=>[name,row[i]])));
    };
    const waitHeader = async expected => {
        await visible(table.getByRole('button', { name: expected }));
    };
    await generate();
    await waitHeader(/Cities.*↓2/);
    assert.deepEqual((await heads()).slice(1), ['Nation','Cities↓2','Position↑1','Leader']);
    const initial = await records();
    assert.ok(initial.length >= 3);
    // Check that both criteria are reflected in the materialized ordering.
    const parsed = initial.map(row => [Number(row[3].replaceAll(',','')), Number(row[2].replaceAll(',',''))]);
    assert.ok(parsed.every(([a,b],i) => !i || parsed[i-1][0] < a || (parsed[i-1][0] === a && parsed[i-1][1] >= b)));
    await shot('data02-01-initial');
    const tableSearch = page.getByRole('searchbox', { name: 'Search table' });
    await tableSearch.fill('Alder Reach');
    await visible(table.getByText('Alder Reach', { exact: true }));
    await table.getByText('Fern Crossing', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal((await exportRows()).length, 1);
    await tableSearch.fill('');
    await visible(table.getByText('Fern Crossing', { exact: true }));
    const directDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download table as CSV' }).click();
    assert.ok((await directDownload).suggestedFilename().endsWith('.csv'));
    assert.equal(await page.getByLabel('Add column expression').isVisible(), false, 'applied result starts with composer closed');
    assert.equal(await composer.isVisible(), false);
    await visible(page.getByRole('button', { name: 'Edit population' }).filter({hasText:'Copper Coast'}));
    await columns();
    await visible(page.getByRole('button', { name: '+ Column', exact: true }));
    await page.locator('[data-edit-column="{getleader}"]').click();
    const editor = page.getByRole('form', { name: 'Edit column' });
    await visible(editor.getByRole('button', { name: 'Choose measure' }));
    await editor.getByRole('button', { name: 'Choose measure' }).click();
    await page.getByRole('dialog').getByRole('combobox').fill('getscore');
    await page.getByRole('dialog').getByRole('option', { name: /getscore/i }).first().click();
    await editor.getByLabel('Column heading (alias)').fill('Score');
    await editor.getByRole('button', { name: 'Save column' }).click();
    await expert();
    await page.getByLabel('Add column expression').fill('{getalliance_id};Alliance ID');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.locator('[data-edit-column="{getscore}"]').click();
    await editor.getByRole('button', { name: '← Earlier' }).click();
    await editor.getByRole('button', { name: '← Earlier' }).click();
    await editor.getByRole('button', { name: 'Cancel' }).click();
    // Editing the draft must not alter the previous result.
    assert.deepEqual((await heads()).slice(1), ['Nation','Cities↓2','Position↑1','Leader']);
    await generate();
    await waitHeader(/Score/);
    assert.deepEqual((await heads()).slice(1), ['Nation','Score','Cities↓2','Position↑1','Alliance ID']);
    const changed = await records();
    assert.equal(changed.length, initial.length);
    const priorByName = new Map(initial.map(row => [row[1], row]));
    for (const row of changed) {
        const before = priorByName.get(row[1]);
        assert.ok(before, 'same nation');
        assert.equal(row[3], before[2], 'cities stay attached to nation');
        assert.equal(row[4], before[3], 'position stays attached to nation');
        assert.ok(row[2], 'score under Score');
    }
    const exact = await exportRows();
    assert.ok(exact.every(row=>Number(row['Alliance ID'])===91001 && Number(row.Score)>0));
    await shot('data02-02-committed');
    // The second criterion changes tie order, and shares the same committed columns.
    await columns();
    await page.locator('[data-column="{getcities}"] [data-sort-index]').click(); // descending -> off
    await page.locator('[data-column="{getcities}"] [data-sort-index]').click(); // off -> ascending
    await generate();
    await waitHeader(/Cities.*↑2/);
    const asc = (await records()).map(row => [Number(row[4].replaceAll(',','')), Number(row[3].replaceAll(',',''))]);
    assert.ok(asc.every(([a,b],i) => !i || asc[i-1][0] < a || (asc[i-1][0] === a && asc[i-1][1] <= b)));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await table.evaluate(el => {el.parentElement.scrollLeft=0;});
    await shot('data02-03-phone');
    const geometry=await table.evaluate(el=>{
        const host=el.parentElement, visible=host.getBoundingClientRect();
        return {width:host.clientWidth,scrollWidth:host.scrollWidth,offset:host.scrollLeft,
            columns:[...el.querySelectorAll("thead th")].map(th=>({label:th.innerText,box:Math.round(th.getBoundingClientRect().left-visible.left),width:Math.round(th.getBoundingClientRect().width)}))};
    });
    console.log('Custom comparison phone geometry:',JSON.stringify(geometry));
    assert.ok(geometry.scrollWidth>geometry.width);
    assert.ok(geometry.columns.some(column=>column.label.includes("Alliance ID")));
    await table.evaluate(el => el.parentElement.scrollLeft=el.parentElement.scrollWidth-el.parentElement.clientWidth);
    await shot('data02-04-phone-scrolled');
    await population();
    const search = composer.getByRole('group', { name: 'Population selector' }).locator('input').first();
    await visible(search);
    await visible(composer.getByLabel('Add column expression'));
    await shot('data02-05-phone-selection');
    // The real selection expression supports named suggestions and literal
    // filters together; no separate mode can discard an existing expression.
    await search.fill('AA:91001,AA:Harbor');
    await page.getByRole('option', { name: /Harbor Council/i }).first().click();
    assert.match(await search.inputValue(), /^AA:91001,AA:(?:Harbor Council|91002)$/i);
    await search.fill('AA:91002');
    await page.keyboard.press('Tab');
    await visible(page.locator('input[value="AA:91002"]:visible'));
    await columns();
    await page.locator('[data-edit-column="{getscore}"]').click();
    await visible(editor);
    await shot('data02-06-phone-edit');
    await editor.getByLabel('Column heading (alias)').fill('Draft score');
    await composer.getByRole('button', { name: 'View results' }).click();
    await page.getByRole('button', { name: 'Resume draft' }).click();
    assert.equal(await editor.getByLabel('Column heading (alias)').inputValue(), 'Draft score');
    assert.equal(await composer.getByRole('button', {name: 'Generate Table'}).isEnabled(), false);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    const previousRows = await records();
    await page.getByRole('button', { name: '+ Column', exact: true }).click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('combobox').fill('getleader');
    await picker.getByRole('option', { name: /getleader/i }).first().click();
    await visible(page.locator('[data-edit-column="{getleader}"]'));
    assert.equal((await heads()).length, 6);
    await population();
    await expression();
    await visible(page.locator('input[value="AA:91002"]:visible'));
    assert.deepEqual(await records(), previousRows);
    await composer.getByRole('button', { name: 'View results' }).click();
    await visible(page.getByRole('button', { name: 'Resume draft' }));
    assert.deepEqual(await records(), previousRows);
    await page.getByRole('button', {name:'Refresh table'}).click();
    await page.getByRole('button', {name:'Refresh table'}).waitFor();
    await page.getByRole('button', {name:'Resume draft'}).click();
    assert.deepEqual(await records(), previousRows);
    await visible(page.locator('input[value="AA:91002"]:visible'));
    await generate();
    await waitHeader(/Leader/i);
    await table.getByText('Iron Shoals', { exact: true }).waitFor();
    const changedPopulation = await records();
    assert.ok(changedPopulation.length > 0);
    assert.ok((await exportRows()).every(row=>Number(row['Alliance ID'])===91002));
    // Existing result link opens the actual applied query, not the pending population or expression.
    await table.evaluate(el => el.parentElement.scrollLeft=0);
    await shot('data02-07-phone-population');
    // Exact cell inspection after changing both measure and population.
    const scoreTrigger = table.locator('tbody tr').filter({ hasText: 'Iron Shoals' }).locator('td').nth(2).getByRole('button');
    if (await scoreTrigger.count()) {
        await scoreTrigger.click();
        await visible(page.getByRole('button', { name: 'Copy value' }));
        await page.keyboard.press('Escape');
    }
    await population();
    await composer.getByRole('combobox', { name: 'Selection presets' }).selectOption('All');
    await visible(page.getByText(/Showing/));
    await composer.getByRole('button', { name: 'View results' }).click();
    await page.getByRole('link', { name: 'Home', exact: true }).first().click();
    await page.goBack();
    await visible(page.getByRole('button', { name: 'Resume draft' }));
    await table.getByText('Iron Shoals', { exact: true }).waitFor();
    assert.deepEqual(await records(), changedPopulation);
    await page.getByRole('button', { name: 'Resume draft' }).click();
    await composer.getByRole('button', { name: 'Discard draft' }).click();
    await waitHeader(/leader/i);
    const restoredPopulation = await records();
    assert.deepEqual(restoredPopulation, changedPopulation);
    assert.ok((await exportRows()).every(row=>Number(row['Alliance ID'])===91002));
    // A rejected replacement retains old rows and export.
    await setPopulation('AA:91002', 'AA:91003');
    await columns();
    await expert();
    await page.getByLabel('Add column expression').fill('{getspies};Spies');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await generate();
    await visible(page.getByRole('alert').filter({ hasText: 'Previous result retained' }));
    assert.deepEqual(await records(), restoredPopulation);
    assert.ok((await exportRows()).every(row=>Number(row['Alliance ID'])===91002));
    await composer.getByRole('button', { name: 'Discard draft' }).click();
    await table.evaluate(el => el.parentElement.scrollLeft=0);
    await shot('data02-08-phone-restored');
    // Shared loaded result: enter through its real view URL; in-place edit
    // leaves the applied rows and applied roster handoff intact until Generate.
    await page.setViewportSize({ width: 1440, height: 900 });
    const shared = new URLSearchParams({type:'DBNation',sel:'AA:91001'});
    shared.append('col','{getnation};Nation');
    shared.append('col','{getalliance_id};Alliance ID');
    await go('/view_table?' + encodeURIComponent(shared.toString()));
    await visible(page.getByRole('button', { name: 'Edit Table' }));
    await table.getByText('Fern Crossing',{exact:true}).waitFor();
    await page.getByRole('button', { name: 'Edit Table' }).click();
    await page.locator('input[value="AA:91001"]:visible').fill('AA:91002');
    await page.keyboard.press('Tab');
    await visible(page.getByText(/Unapplied changes/));
    assert.ok((await exportRows()).every(row=>Number(row['Alliance ID'])===91001));
    const priorHref = await page.getByRole('link',{name:'Compare nations',exact:true}).getAttribute('href');
    await shot('data02-09-loaded-draft');
    await generate();
    await table.getByText('Iron Shoals',{exact:true}).waitFor();
    assert.ok((await exportRows()).every(row=>Number(row['Alliance ID'])===91002));
    assert.notEqual(await page.getByRole('link',{name:'Compare nations',exact:true}).getAttribute('href'),priorHref);
    const closeEditor = page.getByRole('button',{name:'Close editor'});
    if (await closeEditor.isVisible()) await closeEditor.click();
    assert.equal(await page.getByRole('region',{name:'Query draft'}).count(),0);
    await shot('data02-10-loaded-result');
    console.log('PASS builder and loaded-table draft, atomic replacement, failure, return, exact export and applied continuation');
}
