import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Real custom-table result; independent of the layout of the draft editor.
export async function checkData02Semantics({ page, go, visible, shot, touch }) {
    await page.getByRole('link', { name: /Tables|Table Builder/i }).first().click();
    const params = new URLSearchParams({ type: 'DBNation', sel: 'AA:91001' });
    for (const col of ['{getnation};Nation', '{getalliance_id};Alliance ID', '{getposition};Position', '{getscore};Score']) {
        params.append('col', col);
    }
    params.append('sort', '2;asc');
    await go('/custom_table?' + encodeURIComponent(params.toString()));
    await page.reload();
    const generate = page.getByRole('button', { name: 'Generate Table' });
    try { await generate.waitFor({ timeout: 7000 }); }
    catch (error) {
        if (!await page.getByText('This app tab is out of sync with the latest deploy.').isVisible()) throw error;
        await page.reload();
        await visible(generate);
    }
    if (touch) await page.setViewportSize({ width: 390, height: 844 });
    await generate.click();
    const table = page.getByRole('table').last();
    await visible(table.getByRole('button', { name: /Position.*↑/ }));
    await table.getByText('Fern Crossing', { exact: true }).waitFor();
    const readRows = () => table.locator('tbody tr').evaluateAll(rows => rows.map(r => {
        const cells = Array.from(r.querySelectorAll('td'));
        if (cells.length !== 5) return null;
        return { name: cells[1].innerText.trim(), id: cells[2].innerText.trim(),
            position: cells[3].innerText.trim(), ordinal: cells[3].querySelector('button[title]')?.title };
    }).filter(Boolean));
    const results = await readRows();
    assert.ok(results.length >= 3);
    const labels = ['Unaffiliated', 'Applicant', 'Member', 'Officer', 'Heir', 'Leader'];
    for (const row of results) {
        assert.equal(row.id, '91001');
        assert.equal(row.position, labels[Number(row.ordinal)]);
    }
    const ordinals = results.map(row => Number(row.ordinal));
    assert.ok(ordinals.every((rank, i) => i === 0 || ordinals[i - 1] <= rank));
    if (touch) await table.evaluate(el => { el.parentElement.scrollLeft = el.parentElement.scrollWidth; });
    await shot(touch ? 'data02-semantic-phone' : 'data02-semantic-desktop');
    const applicant = table.getByRole('button', { name: 'Applicant', exact: true }).first();
    await applicant.click();
    await visible(page.getByRole('dialog', { name: 'Position' }).getByText('1', { exact: true }));
    await visible(page.getByRole('button', { name: 'Copy value' }));
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Export' }).click();
    const promise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: 'Download TSV', exact: true }).click();
    const file = await promise;
    const [header, ...rows] = (await readFile(await file.path(), 'utf8')).trimEnd().split(/\r?\n/).map(line => line.split('\t'));
    assert.deepEqual(header, ['Nation', 'Alliance ID', 'Position', 'Score']);
    assert.deepEqual(rows.map(row => row[1]), results.map(() => '91001'));
    assert.deepEqual(rows.map(row => row[2]), results.map(row => row.ordinal));
    console.log('PASS exact ID, readable membership, raw order/inspection/TSV:', JSON.stringify(results));
}
