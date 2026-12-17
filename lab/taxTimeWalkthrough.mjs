import assert from 'node:assert/strict';

export async function checkTaxTime({ page, reset, visible, shot }) {
    // A concurrent dependency scan failure may leave this fresh lab tab on
    // the application's stale-chunk recovery screen. Reload the same isolated
    // session once, rather than modifying other activities' sources.
    page.setDefaultTimeout(60000);
    try {
        await reset('officer');
    } catch (error) {
        const reload = page.getByRole('button', { name: 'Reload app', exact: true });
        if (!await reload.isVisible()) throw error;
        await reload.click();
        await visible(page.getByRole('heading', { name: 'Locutus', exact: true }));
        await visible(page.getByText('Copper Coast | Alliance', { exact: true }));
    } finally {
        page.setDefaultTimeout(30000);
    }
    const requested = [];
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname !== '/api/query') return;
        const body = new URLSearchParams(request.postData() ?? '');
        for (const [endpoint, args] of JSON.parse(body.get('queries') ?? '[]')) {
            if (endpoint.startsWith('tax_expense_by_time')) requested.push({ endpoint, args });
        }
    });
    const count = endpoint => requested.filter(item => item.endpoint === endpoint).length;
    const main = 'tax_expense_by_time';
    const bracket = 'tax_expense_by_time_bracket';
    const resources = 'tax_expense_by_time_resources';
    const link = page.getByRole('link', { name: 'Taxes over time', exact: true }).first();
    if (!(await link.isVisible())) await page.getByRole('button', { name: 'Economy', exact: true }).click();
    await link.click();

    const chart = page.getByRole('slider', { name: 'Plot time point' });
    const series = page.getByRole('combobox', { name: 'Tax series' });
    const compare = page.getByRole('combobox', { name: 'Compare bracket' });
    const period = page.getByRole('combobox', { name: 'Period' });
    await visible(chart);
    await visible(page.getByRole('button', { name: /^Income:/ }));
    await visible(page.getByRole('button', { name: /^Expense:/ }));
    await visible(page.getByRole('button', { name: /^Net:/ }));
    assert.equal(count(main), 1);
    assert.equal(count(bracket), 0);
    assert.equal(count(resources), 0);
    await shot('tax-time-overview');

    await series.selectOption('bracket:97001');
    await visible(page.getByRole('button', { name: /^Income:/ }));
    await compare.selectOption('bracket:97002');
    const standardIncome = page.getByRole('button', { name: /^Standard · Income:/ });
    await visible(standardIncome);
    await visible(page.getByRole('button', { name: /^Relief · Net:/ }));
    assert.equal(count(bracket), 2);
    assert.equal(count(main), 1);
    await shot('tax-time-bracket-comparison');

    await chart.focus();
    await chart.press('Home');
    assert.equal(await chart.getAttribute('aria-valuenow'), '0');
    await standardIncome.click();
    assert.equal(await standardIncome.getAttribute('aria-pressed'), 'false');
    await period.selectOption('7d'); // Draft only.
    await page.getByRole('radio', { name: 'Moving avg', exact: true }).click();
    await page.getByRole('combobox', { name: 'Moving average window' }).selectOption('12');
    await page.waitForURL(url => url.hash.includes('movingAverageWindow=12') && !url.hash.includes('start=7d'));
    assert.equal(await period.inputValue(), '7d');
    assert.equal(await standardIncome.getAttribute('aria-pressed'), 'false');
    assert.equal(await chart.getAttribute('aria-valuenow'), '0');
    assert.equal(count(main), 1);
    assert.equal(count(bracket), 2);
    await page.getByRole('radio', { name: 'By transaction type' }).click();
    await visible(page.getByRole('button', { name: /^Standard · Tax receipts:/ }));
    assert.equal(count(bracket), 2);

    await series.selectOption('resource:STEEL');
    await visible(page.getByRole('button', { name: /^Tax receipts:/ }));
    assert.equal(count(resources), 1);
    assert.equal(count(main), 1);
    await page.getByRole('radio', { name: 'Market value' }).click();
    await visible(page.getByText('Current market price:', { exact: false }));
    await visible(chart);
    assert.equal(count(resources), 1);
    assert.equal(count(main), 1);
    await page.getByRole('combobox', { name: 'Compare resource' }).selectOption('resource:FOOD');
    await visible(page.getByRole('button', { name: /Steel · Tax receipts:/ }));
    await visible(page.getByRole('button', { name: /Food · Expiring transfers:/ }));
    await visible(page.getByRole('button', { name: /Food · Other outgoing transfers:/ }));
    assert.equal(count(resources), 1);
    assert.equal(count(main), 1);
    await shot('tax-time-resource-value');
    // Different resource amounts must not be compared on one raw-unit axis.
    await page.getByRole('radio', { name: 'Amount', exact: true }).click();
    await visible(page.getByRole('button', { name: /^Tax receipts:/ }));
    assert.equal(await page.getByRole('combobox', { name: 'Compare resource' }).count(), 0);

    await page.getByRole('checkbox', { name: 'Include deposits' }).check();
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForURL(url => url.hash.includes('start=7d') && url.hash.includes('includeDeposits=true') && url.hash.includes('movingAverageWindow=12'));
    await visible(page.getByRole('button', { name: /^Net:/ }));
    assert.equal(count(main), 2);
    assert.equal(count(bracket), 2);
    assert.equal(count(resources), 1);
    assert.equal(await series.inputValue(), 'total');
    assert.equal(await page.getByRole('radio', { name: 'Moving avg', exact: true }).getAttribute('aria-checked'), 'true');

    await period.selectOption('custom');
    await visible(page.getByRole('group', { name: 'From', exact: true }));
    await visible(page.getByRole('group', { name: 'To (now if empty)', exact: true }));
    await period.selectOption('7d');
    const population = page.getByRole('group', { name: 'Population (all if empty)' }).locator('input').first();
    await population.fill('92001');
    await population.press('Tab');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForURL(url => url.hash.includes('nationList=92001'));
    await visible(page.locator('[data-recent-page-key]:not([hidden])').getByText('1 current member', { exact: true }));
    assert.equal(count(main), 3);
    const last = requested.filter(item => item.endpoint === main).at(-1);
    assert.equal(last.args.nationFilter, '92001');
    assert.equal('chartMode' in last.args, false);
    assert.equal('datasetId' in last.args, false);
    await page.getByRole('button', { name: 'Reset tax filters' }).click();
    await visible(page.locator('[data-recent-page-key]:not([hidden])').getByText('4 current members', { exact: true }));
    assert.equal(await period.inputValue(), '30d');

    async function settlePlot() {
        await visible(chart);
        await page.waitForFunction(() => {
            const graph = document.querySelector('[aria-label="Plot time point"]');
            const canvas = graph?.querySelector('canvas');
            if (!canvas || !graph) return false;
            const plot = graph.getBoundingClientRect();
            const view = canvas.getBoundingClientRect();
            return Math.abs(plot.width - view.width) < 2 && Math.abs(plot.height - view.height) < 2
                && Math.abs(canvas.width / window.devicePixelRatio - plot.width) < 2
                && Math.abs(canvas.height / window.devicePixelRatio - plot.height) < 2;
        });
        // Chart.js has a 20 ms resizeDelay; its redraw follows the canvas size update.
        await page.waitForTimeout(60);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await settlePlot();
    const filterToggle = page.getByRole('button', { name: 'Receipt and population filters' });
    await visible(filterToggle);
    assert.equal(await filterToggle.getAttribute('aria-expanded'), 'false');
    await shot('tax-time-narrow-overview');
    await filterToggle.click();
    await visible(page.getByRole('checkbox', { name: 'Include deposits' }));
    await page.getByRole('checkbox', { name: 'Include deposits' }).check();
    await population.fill('92001');
    await population.press('Tab');
    await filterToggle.click();
    assert.equal(await filterToggle.getAttribute('aria-expanded'), 'false');
    await page.getByRole('combobox', { name: 'Time display', exact: true }).selectOption('cumulative');
    await filterToggle.click();
    assert.equal(await page.getByRole('checkbox', { name: 'Include deposits' }).isChecked(), true);
    assert.equal(await population.inputValue(), '92001');
    await shot('tax-time-narrow-refine');
    // Committing the draft changes the receipt dataset, not its chart presentation.
    const beforeApply = count(main);
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForURL(url => url.hash.includes('nationList=92001') && url.hash.includes('includeDeposits=true'));
    await visible(page.locator('[data-recent-page-key]:not([hidden])').getByText('1 current member', { exact: true }));
    assert.equal(count(main), beforeApply + 1);
    assert.equal(await filterToggle.getAttribute('aria-expanded'), 'false');
    assert.match(await filterToggle.innerText(), /\(2\)/);
    await page.getByRole('button', { name: 'Reset tax filters' }).click();
    await visible(page.locator('[data-recent-page-key]:not([hidden])').getByText('4 current members', { exact: true }));
    assert.equal(await filterToggle.getAttribute('aria-expanded'), 'false');
    await series.selectOption('bracket:97001');
    await compare.selectOption('bracket:97004');
    await visible(page.getByRole('button', { name: /^Recovery · Net:/ }));
    const plotBounds = await chart.boundingBox();
    const legendBounds = await page.getByRole('group', { name: 'Chart series' }).boundingBox();
    assert.ok(plotBounds && legendBounds && legendBounds.y > plotBounds.y + plotBounds.height);
    console.log('Narrow canvas and series bounds:', plotBounds, legendBounds);
    await settlePlot();
    await shot('tax-time-narrow-comparison');
    const slider = page.getByRole('slider', { name: 'Time point', exact: true });
    await visible(slider);
    await slider.scrollIntoViewIfNeeded();
    await slider.fill('120');
    assert.equal(await chart.getAttribute('aria-valuenow'), '120');
    await shot('tax-time-narrow-point');
    await page.setViewportSize({ width: 320, height: 720 });
    await settlePlot();
    await shot('tax-time-320-point');
    await page.setViewportSize({ width: 780, height: 900 });
    await settlePlot();
    await shot('tax-time-intermediate');
    console.log('PASS tax time: ordinary entry, lazy real-shaped details, presentation-only controls, drafts, period/population and narrow time inspection');
}
