import assert from 'node:assert/strict';

// Same normal route/transport as the ordinary tax walkthrough, only with a
// much larger report population. No commands are run against these members.
export async function checkTaxScale({ page, reset, visible, shot, api, touch }) {
    const activate = async locator => touch ? locator.tap() : locator.click();
    const enterTaxes = async () => {
        const taxes = page.getByRole('link', { name: 'Taxes', exact: true }).first();
        if (!(await taxes.isVisible())) await activate(page.getByRole('button', { name: 'Economy', exact: true }));
        await activate(taxes);
    };
    const totalButton = page.getByRole('button', { name: 'Total', exact: true });
    const detail = name => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) }).first();
    const back = page.getByRole('button', { name: 'Brackets', exact: true });
    const memberInFrame = async (row, message) => {
        await visible(row);
        const box = await row.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize().height, message + ': ' + JSON.stringify(box));
    };

    await reset('officer');
    await enterTaxes();
    const report = await api('tax_expense', { start: '30d' });
    assert.equal(report.total.nationCount, 132);
    assert.ok(report.brackets.length >= 22);
    await visible(totalButton);
    await activate(totalButton);
    const total = detail('Total');
    await visible(total.getByRole('tab', { name: 'Members (132)', exact: true }));
    const alder = total.getByRole('row').filter({ hasText: 'Alder Reach' });
    await memberInFrame(alder, 'desktop long comparison leads directly to the member grid');
    await shot('tax-scale-desktop-selected');

    // From normal narrow entry, the summary and selected report are two
    // views of one applied dataset, not two routes or duplicated reports.
    await page.setViewportSize({ width: 390, height: 844 });
    await visible(back);
    await activate(back);
    await totalButton.scrollIntoViewIfNeeded();
    await shot('tax-scale-narrow-comparison');
    await activate(totalButton);
    await memberInFrame(alder, 'narrow long comparison leads directly to the member grid');
    assert.equal(await totalButton.isVisible(), false);
    await visible(total.getByRole('columnheader', { name: 'Net', exact: true }));
    await shot('tax-scale-narrow-members');
    await alder.getByRole('checkbox').check();
    const search = total.getByRole('searchbox', { name: 'Search members' });
    await search.fill('Cedar 070');
    const cedar = total.getByRole('row').filter({ hasText: 'Cedar 070' });
    await visible(cedar);
    await cedar.getByRole('checkbox').check();
    await visible(total.getByRole('button', { name: 'Review selection', exact: true }));
    await activate(total.getByRole('button', { name: 'Review selection', exact: true }));
    await visible(alder);
    await visible(cedar);
    await shot('tax-scale-narrow-checked');
    await activate(total.getByRole('button', { name: 'Back to members', exact: true }));
    assert.equal(await search.inputValue(), 'Cedar 070');
    await activate(total.getByRole('button', { name: 'Columns', exact: true }));
    const editor = page.getByRole('dialog', { name: 'Customize columns', exact: true });
    await activate(editor.getByRole('button', { name: 'Edit column Net', exact: true }));
    const edit = editor.getByRole('form', { name: 'Edit column' });
    await edit.getByLabel('Column heading (alias)').fill('Period net');
    await activate(edit.getByRole('button', { name: 'Save column', exact: true }));
    await activate(editor.getByRole('button', { name: 'Save', exact: true }));
    await visible(total.getByRole('columnheader', { name: 'Period net', exact: true }));
    await page.setViewportSize({ width: 320, height: 844 });
    await memberInFrame(cedar, 'checked narrowed report retains a useful member row at 320px');
    await shot('tax-scale-320px-selected');
    await page.setViewportSize({ width: 390, height: 844 });
    await activate(total.getByRole('tab', { name: 'Resources', exact: true }));
    await visible(total.getByRole('region', { name: 'Income, expense and net resource quantities' }));
    await shot('tax-scale-narrow-resources');
    await activate(total.getByRole('tab', { name: 'Members (132)', exact: true }));
    assert.equal(await search.inputValue(), 'Cedar 070');
    await activate(back);
    await visible(totalButton);
    await activate(totalButton);
    await visible(cedar);
    assert.equal(await search.inputValue(), 'Cedar 070');
    assert.equal(await cedar.getByRole('checkbox').isChecked(), true);

    // The direct assignment and compact action menu retain the full checked
    // set, including the hidden Alder row. Opening or closing is not execution.
    const commands = [];
    const record = request => {
        const url = new URL(request.url());
        if (/^\/sse\//.test(url.pathname)) commands.push(decodeURIComponent(url.pathname));
    };
    page.on('request', record);
    await activate(total.getByRole('button', { name: 'Change bracket', exact: true }));
    const assignment = page.getByRole('dialog', { name: 'Change tax bracket', exact: true });
    await visible(assignment.getByText('Alder Reach', { exact: true }));
    await visible(assignment.getByText('Cedar 070', { exact: true }));
    assert.equal(await assignment.getByRole('listitem').count(), 2);
    await activate(assignment.getByRole('button', { name: 'Close', exact: true }));
    await assignment.waitFor({ state: 'hidden' });
    const menu = total.getByRole('button', { name: 'More member actions', exact: true });
    await activate(menu);
    await shot('tax-scale-narrow-actions');
    await activate(page.getByRole('menuitem', { name: 'Change deposit credit', exact: true }));
    const credit = page.getByRole('dialog', { name: 'Change deposit credit', exact: true });
    await visible(credit.getByRole('listitem').filter({ hasText: 'Alder Reach' }));
    await visible(credit.getByRole('listitem').filter({ hasText: 'Cedar 070' }));
    assert.equal(await credit.getByRole('listitem').count(), 2);
    await activate(credit.getByRole('button', { name: 'Close', exact: true }));
    await credit.waitFor({ state: 'hidden' });
    await activate(menu);
    await activate(page.getByRole('menuitem', { name: 'Grant cost', exact: true }));
    const grant = page.getByRole('dialog', { name: 'Grant Cost', exact: true });
    await visible(grant);
    const receivers = grant.locator('[data-arg-name="receivers"]');
    await visible(receivers);
    const receiverValues = await receivers.evaluate(el => [el.textContent, ...Array.from(el.querySelectorAll('input,textarea,[data-value]')).map(field => field.value ?? field.getAttribute('data-value'))].join(' '));
    assert.match(receiverValues, /92001/);
    assert.match(receiverValues, /92669/);
    assert.doesNotMatch(receiverValues, /92002/);
    await shot('tax-scale-grant-cost');
    await activate(grant.getByRole('button', { name: 'Close', exact: true }));
    await grant.waitFor({ state: 'hidden' });
    assert.equal(commands.length, 0, 'opening any checked action does not execute a command');
    page.off('request', record);

    // A bracket well down the comparison should lead to its own member list,
    // and return should make the same bracket reachable immediately.
    await activate(back);
    const tier = page.getByRole('button', { name: 'Tier 18', exact: true });
    await activate(tier);
    const selectedTier = detail('Tier 18');
    await visible(selectedTier.getByRole('tab', { name: 'Members (2)', exact: true }));
    await memberInFrame(selectedTier.getByRole('row').filter({ hasText: 'Cedar 098' }), 'lower bracket opens its report in frame');
    await shot('tax-scale-narrow-bracket');
    await activate(back);
    await visible(tier);
    await activate(totalButton);
    await visible(total.getByRole('columnheader', { name: 'Period net', exact: true }));
    await search.fill('Cedar 070');
    await visible(cedar);
    assert.equal(await cedar.getByRole('checkbox').isChecked(), true, 'switching brackets retains each checked ID set');
    console.log('PASS scaled Taxes: 132 members, 22+ actual report brackets; direct selected report and back, shared virtual member table/search/selection, resources, reviewed hidden checked members and unexecuted grant cost');
}
