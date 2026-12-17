import assert from 'node:assert/strict';
import { checkTaxScale } from './taxScaleWalkthrough.mjs';

export async function checkTaxExpenses({ page, reset, visible, shot, api, touch }) {
    if (process.env.LAB_TAX_SCENARIO === 'scale') return checkTaxScale({ page, reset, visible, shot, api, touch });
    const dialogShot = async (locator, name) => {
        await locator.evaluate(el => Promise.all(el.getAnimations({ subtree: true })
            .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
            .map(animation => animation.finished.catch(() => {}))));
        await shot(name);
    };
    const activate = async locator => touch ? locator.tap() : locator.click();
    const totalButton = page.getByRole('button', { name: 'Total', exact: true });
    // DOM visibility alone is insufficient: a shrink-to-fit wrapper can clip
    // every cell while the underlying table and buttons remain mounted.
    const checkComparisonGeometry = async (narrow, visibleMeasures = 3) => {
        const firstMeasure = narrow ? "Net value" : "Income value";
        await page.getByRole("columnheader", { name: firstMeasure, exact: true }).first().waitFor({ state: "visible" });
        await page.waitForFunction(({ narrow }) => {
            const grid = [...document.querySelectorAll('[aria-label="Table scroll area"]')].find(el => el.querySelector('button[title="All report members and resources"]'));
            return grid?.querySelectorAll("thead th")[1]?.textContent.trim().startsWith(narrow ? "Net" : "Income");
        }, { narrow });
        const geometry = await totalButton.evaluate(button => {
            const grid = button.closest('[aria-label="Table scroll area"]');
            const row = button.closest('tr');
            const width = grid.clientWidth;
            const gridRect = grid.getBoundingClientRect();
            const measures = Array.from(row.cells).slice(1, 4).map(cell => ({ text: cell.textContent, right: cell.getBoundingClientRect().right }));
            const visible = measures.filter(cell => cell.right <= gridRect.right + 1).length;
            const comparisonWidth = row.cells[0].getBoundingClientRect().width + row.cells[1].getBoundingClientRect().width;
            const rect = button.getBoundingClientRect();
            const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return { width, comparisonWidth, scrollWidth: grid.scrollWidth, parentWidth: grid.parentElement.clientWidth, measures, visible, hit: button.contains(hit) };
        });
        assert.ok(geometry.width >= geometry.comparisonWidth - 1 && geometry.hit, `Bracket and primary quantity must be visible and Total reachable: ${JSON.stringify(geometry)}`);
        assert.ok(geometry.visible >= visibleMeasures, `Expected ${visibleMeasures} quantities visible: ${JSON.stringify(geometry)}`);
        if (narrow) {
            assert.ok(geometry.scrollWidth > geometry.width, 'Narrow comparison must scroll to remaining columns');
            await totalButton.evaluate(button => {
                const grid = button.closest('[aria-label="Table scroll area"]');
                grid.scrollLeft = grid.scrollWidth;
            });
            assert.ok(await totalButton.evaluate(button => button.closest('[aria-label="Table scroll area"]').scrollLeft > 0), 'Remaining columns must be horizontally reachable');
            await totalButton.evaluate(button => { button.closest('[aria-label="Table scroll area"]').scrollLeft = 0; });
        } else {
            assert.equal(geometry.scrollWidth, geometry.width, 'Desktop should fit all summary columns');
        }
    };
    await reset('officer');
    const taxes = page.getByRole('link', { name: 'Taxes', exact: true }).first();
    if (!(await taxes.isVisible())) await page.getByRole('button', { name: 'Economy', exact: true }).click();
    await taxes.click();
    const growth = page.getByRole('row').filter({ hasText: 'Growth' });
    await visible(growth);
    await visible(growth.getByText('0%', { exact: true }).first());
    const standard = page.getByRole('row').filter({ hasText: 'Standard' });
    await visible(standard.getByText('25%', { exact: true }).first());
    await visible(page.getByRole('checkbox', { name: 'Require grant tag' }));
    assert.equal(await page.getByRole('checkbox', { name: 'Require grant tag' }).isChecked(), true);
    assert.equal(await page.getByRole('checkbox', { name: 'Require expiry/decay' }).isChecked(), true);
    assert.equal(await page.getByRole('checkbox', { name: 'Include deposits' }).isChecked(), false);
    await visible(page.getByRole('row').filter({ hasText: 'Recovery' }).getByText('0', { exact: true }));
    await visible(page.getByRole('row').filter({ hasText: 'Tax #97009' }));
    await checkComparisonGeometry(false);
    await shot('tax-expenses-overview');
    const period = page.getByRole('combobox', { name: 'Period', exact: true });
    assert.equal(await period.inputValue(), '30d');
    await period.selectOption('custom');
    await visible(page.getByRole('group', { name: 'From', exact: true }));
    await period.selectOption('7d');
    await page.getByRole('checkbox', { name: 'Require grant tag' }).uncheck();
    await page.getByRole('checkbox', { name: 'Include deposits' }).check();
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForURL(url => url.hash.includes('start=7d') && url.hash.includes('dontRequireGrant=true') && url.hash.includes('includeDeposits=true'));
    await page.getByRole('button', { name: 'Recovery', exact: true }).waitFor({ state: 'hidden' });
    await visible(page.getByRole('row').filter({ hasText: 'Recovery' })); // configured bracket remains, no period section
    await shot('tax-filtered-period');
    await page.getByRole('button', { name: 'Reset tax filters' }).click();
    await page.waitForURL(url => !url.hash.includes('start=7d') && !url.hash.includes('includeDeposits'));
    await visible(page.getByRole('button', { name: 'Recovery', exact: true }));
    assert.equal(await period.inputValue(), '30d');
    assert.equal(await page.getByRole('checkbox', { name: 'Require grant tag' }).isChecked(), true);

    const population = page.getByRole('group', { name: 'Population (all if empty)' }).locator('input').first();
    await population.fill('92001');
    await population.press('Tab');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForURL(url => url.hash.includes('nationList=92001'));
    await visible(page.getByRole('row').filter({ hasText: 'Total' }).getByText('1', { exact: true }));
    await activate(totalButton);
    const filteredTotal = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Total', exact: true }) }).first();
    await visible(filteredTotal.getByRole('tab', { name: 'Members (1)', exact: true }));
    await page.getByRole('button', { name: 'Reset tax filters' }).click();
    await page.waitForURL(url => !url.hash.includes('nationList'));
    await visible(page.getByRole('row').filter({ hasText: 'Total' }).getByText('4', { exact: true }));
    await page.getByRole('button', { name: 'Recovery', exact: true }).click();
    const recovery = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recovery', exact: true }) }).first();
    await visible(recovery.getByRole('tab', { name: 'Resources', selected: true }));
    await visible(recovery.getByRole('region', { name: 'Income, expense and net resource quantities' }));
    await page.getByRole('button', { name: 'Total', exact: true }).click();
    const total = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Total', exact: true }) }).first();
    await total.getByRole('tab', { name: 'Resources', exact: true }).click();
    await visible(total.getByRole('region', { name: 'Income, expense and net resource quantities' }));
    await total.getByRole('tab', { name: 'Resources', selected: true }).waitFor({ state: 'visible' });
    assert.equal(await total.getByRole('button', { name: 'Copy income amounts' }).isEnabled(), true);
    await dialogShot(total, 'tax-resource-comparison');
    await total.getByRole('radio', { name: 'Market value', exact: true }).click();
    await visible(total.getByText('Food', { exact: false }).last());
    await shot('tax-market-comparison');
    await total.getByRole('tab', { name: /Members/ }).click();
    const alder = total.getByRole('row').filter({ hasText: 'Alder Reach' });
    const meridian = total.getByRole('row').filter({ hasText: 'Meridian Vale' });
    await visible(total.getByRole('columnheader', { name: 'Current bracket', exact: true }));
    await visible(alder.getByText(/Standard/));
    await visible(meridian.getByText(/Relief/));
    const selected = alder.getByRole('checkbox');
    await selected.check();
    const search = total.getByRole('searchbox', { name: 'Search members' });
    await search.fill('Northglass');
    await visible(total.getByRole('row').filter({ hasText: 'Northglass' }));
    await alder.waitFor({ state: 'hidden' });
    await visible(total.getByText('1 selected · 1 hidden', { exact: true }));
    await total.getByRole('button', { name: 'Review selection' }).click();
    await visible(alder);
    await total.getByRole('button', { name: 'Back to members' }).click();
    assert.equal(await search.inputValue(), 'Northglass');
    await search.clear();
    await visible(alder);
    assert.equal(await selected.isChecked(), true);
    await total.getByRole('tab', { name: 'Resources', exact: true }).click();
    await total.getByRole('tab', { name: /Members/ }).click();
    assert.equal(await selected.isChecked(), true);
    await page.getByRole('button', { name: 'Standard', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'Standard', exact: true }));
    await page.getByRole('button', { name: 'Total', exact: true }).click();
    await visible(selected);
    assert.equal(await selected.isChecked(), true);
    await shot('tax-selected-member');

    // The only POST-like change is the deliberately reviewed source-shaped
    // command in the isolated SSE transport. Merely opening/selecting/canceling
    // must not issue it; the retained historical dataset should not be rewritten.
    const before = await api('tax_expense', { start: '30d' });
    const requested = [];
    const record = request => {
        const url = new URL(request.url());
        if (decodeURIComponent(url.pathname) === '/sse/nation set taxbracket') requested.push(Object.fromEntries(url.searchParams));
    };
    page.on('request', record);
    const change = total.getByRole('button', { name: /Change bracket/ });
    await change.click();
    const dialog = page.getByRole('dialog', { name: 'Change tax bracket' });
    const target = dialog.getByLabel('Tax bracket', { exact: true });
    await visible(dialog.getByText(/Alder Reach/));
    await visible(dialog.getByText(/Standard/));
    const submit = dialog.getByRole('button', { name: 'Assign bracket', exact: true });
    assert.equal(await submit.isDisabled(), true);
    const chooseGrowth = async () => {
        if (await target.evaluate(el => el.tagName === 'SELECT')) await target.selectOption('97003');
        else {
            await target.click();
            await page.getByRole('option', { name: /Growth/ }).click();
        }
    };
    await chooseGrowth();
    assert.match(await target.evaluate(el => el.selectedOptions[0]?.textContent ?? ''), /Growth.*0%.*0%/);
    assert.equal(requested.length, 0);
    await dialogShot(dialog, 'tax-assignment-review');
    await dialog.getByRole('button', { name: /Cancel|Close/, exact: true }).first().click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);
    assert.equal(requested.length, 0);

    await change.click();
    await chooseGrowth();
    await submit.click();
    await visible(dialog.getByText(/Set bracket to .*Growth.*Alder Reach: true/));
    assert.equal(requested.length, 1);
    assert.equal(requested[0].nations, '92001');
    assert.equal(requested[0].bracket, '97003');
    assert.equal(requested[0].internalTaxRate, undefined);
    await dialogShot(dialog, 'tax-assignment-result');

    const after = await api('tax_expense', { start: '30d' });
    const current = (await api('query', { queries: JSON.stringify([['table', { type: 'DBNation', selection_str: '92001,92002', columns: ['{getid}', '{gettax_id}'] }]]) })).results[0];
    assert.deepEqual(after, before, 'assignment must not rewrite the immutable period totals');
    assert.deepEqual(current.cells.slice(1), [[92001, 97003], [92002, 97001]]);
    await dialog.getByRole('button', { name: /Done|Close/, exact: true }).first().click();
    await dialog.waitFor({ state: 'hidden' });
    await visible(alder.getByText(/Growth/));
    assert.equal(await selected.isChecked(), true);
    await shot('tax-assignment-readback');

    const policyRequests = [];
    const trackPolicy = request => {
        const url = new URL(request.url());
        const command = decodeURIComponent(url.pathname).replace(/^\/sse\//, '').toLowerCase();
        if (['nation set taxinternal', 'nation set taxinternalauto', 'tax setnationbracketauto', 'tax info', 'settings info', 'settings delete'].includes(command)) {
            policyRequests.push({ command, ...Object.fromEntries(url.searchParams) });
        }
    };
    page.on('request', trackPolicy);

    await page.setViewportSize({ width: 390, height: 844 });
    const backToBrackets = page.getByRole('button', { name: 'Brackets', exact: true });
    await visible(backToBrackets);
    await activate(backToBrackets);
    await page.evaluate(() => scrollTo(0, 0));
    await totalButton.scrollIntoViewIfNeeded();
    await checkComparisonGeometry(true);
    const refine = page.getByRole('button', { name: 'Receipt and population filters' });
    await visible(refine);
    assert.equal(await refine.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByRole('checkbox', { name: 'Require grant tag' }).isVisible(), false);
    await shot('tax-narrow-overview');
    // Net is the adjacent visible measure, independently inspectable from the bracket.
    const net = totalButton.locator('xpath=ancestor::tr').locator('td').nth(1).getByRole('button');
    const exactNet = '$' + before.total.netValue.toLocaleString('en-US', { maximumFractionDigits: 20 });
    await activate(net);
    const netDetail = page.getByRole('dialog', { name: 'Net value', exact: true });
    await visible(netDetail.getByText(exactNet, { exact: true }));
    await visible(netDetail.getByRole('button', { name: 'Copy value', exact: true }));
    await shot('tax-narrow-exact-net');
    await page.keyboard.press('Escape');
    await netDetail.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 320, height: 844 });
    await checkComparisonGeometry(true, 2);
    await shot('tax-small-overview');
    await page.setViewportSize({ width: 390, height: 844 });
    await checkComparisonGeometry(true);
    await activate(totalButton);
    await visible(alder);
    assert.equal(await totalButton.isVisible(), false, 'selected report replaces narrow comparison');
    const firstMemberInFrame = async () => {
        const box = await alder.boundingBox();
        assert.ok(box && box.y >= 0 && box.y + box.height <= page.viewportSize().height, 'member row must appear immediately without scrolling: ' + JSON.stringify(box));
    };
    await firstMemberInFrame();
    await shot('tax-narrow-table');
    await total.getByRole('tab', { name: 'Resources', exact: true }).click();
    await visible(total.getByRole('region', { name: 'Income, expense and net resource quantities' }));
    await total.getByRole('tab', { name: /Members/ }).click();
    assert.equal(await selected.isChecked(), true);
    await search.fill('Northglass');
    await alder.waitFor({ state: 'hidden' });
    await activate(backToBrackets);
    await visible(totalButton);
    await activate(totalButton);
    await visible(search);
    assert.equal(await search.inputValue(), 'Northglass', 'same report preserves local search on return');
    await search.clear();
    await visible(alder);
    assert.equal(await selected.isChecked(), true);
    await activate(backToBrackets);
    await activate(page.getByRole('button', { name: 'Standard', exact: true }));
    await visible(page.getByRole('heading', { name: 'Standard', exact: true }));
    await shot('tax-narrow-bracket');
    await activate(backToBrackets);
    await activate(totalButton);
    await visible(selected);
    assert.equal(await selected.isChecked(), true);
    await firstMemberInFrame();
    await shot('tax-narrow-selected-return');
    await activate(alder.getByRole('button', { name: 'Alder Reach', exact: true }));
    const member = page.getByRole('dialog', { name: 'Alder Reach', exact: true });
    await visible(member.getByText(/Growth/));
    await visible(member.getByText('Transfers', { exact: true }));
    await activate(member.getByRole('button', { name: 'Resource totals', exact: true }));
    await visible(member.getByRole('region', { name: 'Income, expense and net resource quantities' }));
    await activate(member.getByRole('button', { name: 'Resource totals', exact: true }));
    await dialogShot(member, touch ? 'tax-member-touch' : 'tax-member-narrow');
    await activate(member.getByRole('button', { name: 'Close', exact: true }));
    await member.waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);

    // The inspected member is independent of the checked group. A narrow
    // inspection can review a different member without redirecting selection.
    await activate(meridian.getByRole('button', { name: 'Meridian Vale', exact: true }));
    const other = page.getByRole('dialog', { name: 'Meridian Vale', exact: true });
    await visible(other.getByText(/Relief/));
    await activate(other.getByRole('button', { name: 'Change bracket', exact: true }));
    await visible(dialog.getByText('Meridian Vale', { exact: true }));
    assert.equal(await dialog.getByText('Alder Reach', { exact: true }).count(), 0);
    await chooseGrowth();
    assert.match(await target.evaluate(el => el.selectedOptions[0]?.textContent ?? ''), /Growth.*0%.*0%/);
    await dialogShot(dialog, 'tax-narrow-independent-review');
    await activate(dialog.getByRole('button', { name: 'Close', exact: true }));
    await dialog.waitFor({ state: 'hidden' });
    // Inspect the actual current credit of the independently inspected member,
    // not their required rate or the checked Alder selection.
    const creditDialog = page.getByRole('dialog', { name: 'Change deposit credit' });
    await activate(other.getByRole('button', { name: 'Change deposit credit', exact: true }));
    await visible(creditDialog.getByText(/Meridian Vale/));
    assert.equal(await creditDialog.getByText(/Alder Reach/).count(), 0);
    await activate(creditDialog.getByRole('button', { name: 'Current tax info', exact: true }));
    await visible(creditDialog.getByText(/4\/6/).first());
    assert.equal(policyRequests.length, 1);
    assert.equal(policyRequests[0].command, 'tax info');
    assert.equal(policyRequests[0].nation, '92003');
    await dialogShot(creditDialog, 'tax-narrow-credit-read');
    await activate(creditDialog.getByRole('button', { name: 'Close', exact: true }));
    await creditDialog.waitFor({ state: 'hidden' });
    await activate(other.getByRole('button', { name: 'Close', exact: true }));
    await other.waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);
    assert.equal(await meridian.getByRole('checkbox').isChecked(), false);
    assert.equal(requested.length, 1);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => scrollTo(0, 0));
    await checkComparisonGeometry(false);
    const northglass = total.getByRole('row').filter({ hasText: 'Northglass' });
    await northglass.getByRole('checkbox').check();
    await activate(change);
    await visible(dialog.getByText('Alder Reach', { exact: true }));
    await visible(dialog.getByText('Northglass', { exact: true }));
    assert.equal(await dialog.getByText('Meridian Vale', { exact: true }).count(), 0);
    await target.selectOption('97002');
    await dialogShot(dialog, 'tax-selected-set-review');
    await activate(dialog.getByRole('button', { name: 'Close', exact: true }));
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);
    assert.equal(await northglass.getByRole('checkbox').isChecked(), true);
    assert.equal(requested.length, 1);
    page.off('request', record);

    const byCommand = command => policyRequests.filter(request => request.command === command);
    const chooseMemberAction = async name => {
        await activate(total.getByRole('button', { name: 'More member actions', exact: true }));
        await activate(page.getByRole('menuitem', { name, exact: true }));
    };
    await chooseMemberAction('Change deposit credit');
    await visible(creditDialog.getByText(/Alder Reach/));
    await visible(creditDialog.getByText(/Northglass/));
    assert.equal(await creditDialog.getByText(/Meridian Vale/).count(), 0);
    const money = creditDialog.getByLabel('Money rate', { exact: true });
    const resource = creditDialog.getByLabel('Resource rate', { exact: true });
    const saveCredit = creditDialog.getByRole('button', { name: 'Save credit rate', exact: true });
    await money.fill('15');
    await resource.fill('37');
    await money.fill('101');
    assert.equal(await saveCredit.isDisabled(), true, 'invalid field must not retain last-valid rate');
    await money.fill('-1');
    await visible(saveCredit);
    await dialogShot(creditDialog, 'tax-selected-credit-review');
    assert.equal(byCommand('nation set taxinternal').length, 0);
    await activate(saveCredit);
    await visible(creditDialog.getByText(/internal taxrate to -1\/37/).first());
    assert.equal(byCommand('nation set taxinternal').length, 1);
    const manual = byCommand('nation set taxinternal')[0];
    assert.deepEqual(manual.nations.split(',').map(Number).sort(), [92001, 92002]);
    assert.equal(manual.taxRate, '-1/37');
    assert.equal(manual.bracket, undefined);
    await dialogShot(creditDialog, 'tax-selected-credit-result');
    await activate(creditDialog.getByRole('button', { name: 'Close', exact: true }));
    await creditDialog.waitFor({ state: 'hidden' });
    const readBrackets = async () => (await api('query', { queries: JSON.stringify([['table', {
        type: 'DBNation', selection_str: '92001,92002,92003', columns: ['{getid}', '{gettax_id}'],
    }]]) })).results[0].cells.slice(1);
    assert.deepEqual(await readBrackets(), [[92001, 97003], [92002, 97001], [92003, 97002]], 'credit changes do not change city brackets');
    assert.equal(await selected.isChecked(), true);
    assert.equal(await northglass.getByRole('checkbox').isChecked(), true);

    // An actual one-member read after the write uses the effective default for
    // the saved -1 money rate. Checking another nation did not alter selection.
    await activate(alder.getByRole('button', { name: 'Alder Reach', exact: true }));
    const selectedMember = page.getByRole('dialog', { name: 'Alder Reach', exact: true });
    await activate(selectedMember.getByRole('button', { name: 'Change deposit credit', exact: true }));
    await activate(creditDialog.getByRole('button', { name: 'Current tax info', exact: true }));
    await visible(creditDialog.getByText(/6\/37/).first());
    assert.equal(byCommand('tax info').at(-1).nation, '92001');
    await activate(creditDialog.getByRole('button', { name: 'Close', exact: true }));
    await creditDialog.waitFor({ state: 'hidden' });
    await activate(selectedMember.getByRole('button', { name: 'Close', exact: true }));
    await selectedMember.waitFor({ state: 'hidden' });

    const autoDialog = page.getByRole('dialog', { name: 'Apply tax rules' });
    await chooseMemberAction('Apply tax rules');
    await visible(autoDialog.getByText(/Alder Reach/));
    await visible(autoDialog.getByText(/Northglass/));
    assert.equal(await autoDialog.getByText(/Meridian Vale/).count(), 0);
    assert.equal(await autoDialog.getByRole('checkbox', { name: 'Ping members' }).isChecked(), false);
    await dialogShot(autoDialog, 'tax-auto-rule-review');
    await activate(autoDialog.getByRole('button', { name: 'Apply bracket rules', exact: true }));
    await visible(autoDialog.getByText(/moved city bracket to/).first());
    const autoBracket = byCommand('tax setnationbracketauto')[0];
    assert.equal(byCommand('tax setnationbracketauto').length, 1);
    assert.deepEqual(autoBracket.nations.split(',').map(Number).sort(), [92001, 92002]);
    assert.equal(autoBracket.ping, undefined);
    await activate(autoDialog.getByRole('button', { name: 'Close', exact: true }));
    await autoDialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await readBrackets(), [[92001, 97001], [92002, 97002], [92003, 97002]], 'only checked population receives bracket rules');

    await chooseMemberAction('Apply tax rules');
    await autoDialog.getByRole('radio', { name: 'Deposit credit', exact: true }).check();
    await autoDialog.getByRole('checkbox', { name: 'Ping members' }).check();
    await activate(autoDialog.getByRole('button', { name: 'Apply credit rules', exact: true }));
    await visible(autoDialog.getByText(/moved internal rates to/).first());
    const autoCredit = byCommand('nation set taxinternalauto')[0];
    assert.equal(byCommand('nation set taxinternalauto').length, 1);
    assert.deepEqual(autoCredit.nations.split(',').map(Number).sort(), [92001, 92002]);
    assert.equal(autoCredit.ping, 'true');
    await dialogShot(autoDialog, 'tax-auto-credit-result');
    await activate(autoDialog.getByRole('button', { name: 'Close', exact: true }));
    await autoDialog.waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);
    assert.equal(await northglass.getByRole('checkbox').isChecked(), true);
    assert.deepEqual(await api('tax_expense', { start: '30d' }), before, 'credit and auto application do not overwrite historical receipts');

    // Configured report is required values only. An overlapping rule moved
    // upward changes the saved first-match report, not current assignments.
    const policyButton = page.getByRole('button', { name: 'Tax policy', exact: true });
    await activate(policyButton);
    const policy = page.getByRole('dialog', { name: 'Tax policy', exact: true });
    await visible(policy.getByRole('button', { name: 'Edit bracket rules', exact: true }));
    const requiredBefore = await api('required_tax_rates', {});
    const northRate = report => report.cells.find(row => String(row[0]).includes('Northglass'));
    assert.equal(northRate(requiredBefore)[5], 97002);
    assert.equal(northRate(requiredBefore)[4], '5/8');
    await dialogShot(policy, 'tax-policy-configured');
    await activate(policy.getByRole('tab', { name: 'Required tax rates', exact: true }));
    const northRequired = policy.getByRole('row').filter({ hasText: 'Northglass' });
    await visible(northRequired.getByText('Relief', { exact: true }));
    await visible(northRequired.getByText('5/8', { exact: true }));
    await dialogShot(policy, 'tax-policy-required-report');
    await activate(policy.getByRole('tab', { name: 'Saved rules', exact: true }));
    await activate(policy.getByRole('button', { name: 'Edit bracket rules', exact: true }));
    await visible(policy.getByLabel('Filter 1', { exact: true }));
    assert.equal(await policy.getByLabel('Filter 1', { exact: true }).inputValue(), '#cities>=18');
    await activate(policy.getByRole('button', { name: 'Move rule 2 up', exact: true }));
    assert.equal(await policy.getByLabel('Filter 1', { exact: true }).inputValue(), '#cities>=15');
    assert.equal(byCommand('settings info').length, 0, 'unsaved rules should not mutate configuration');
    assert.equal(northRate(await api('required_tax_rates', {}))[5], 97002, 'unsaved order does not change required report');
    await dialogShot(policy, 'tax-policy-rule-order');
    await activate(policy.getByRole('button', { name: 'Save', exact: true }));
    await visible(policy.getByText(/Set.*REQUIRED_TAX_BRACKET/).first());
    assert.equal(byCommand('settings info').length, 1);
    assert.equal(byCommand('settings info')[0].key, 'REQUIRED_TAX_BRACKET');
    assert.equal(byCommand('settings info')[0].value, '#cities>=15:97001\n#cities>=18:97002\n#cities<15:97003');
    assert.equal(northRate(await api('required_tax_rates', {}))[5], 97001);
    assert.deepEqual(await readBrackets(), [[92001, 97001], [92002, 97002], [92003, 97002]], 'saving policy does not run it');
    await activate(policy.getByRole('button', { name: 'Close editor', exact: true }));
    await activate(policy.getByRole('button', { name: 'Edit credit rules', exact: true }));
    await visible(policy.getByLabel('Credit rate 1', { exact: true }));
    await policy.getByLabel('Credit rate 1', { exact: true }).fill('7/12');
    await activate(policy.getByRole('button', { name: 'Save', exact: true }));
    await visible(policy.getByText(/Set.*REQUIRED_INTERNAL_TAXRATE/).first());
    assert.equal(northRate(await api('required_tax_rates', {}))[4], '7/12');
    await activate(policy.getByRole('button', { name: 'Close editor', exact: true }));
    await activate(policy.getByRole('tab', { name: 'Required tax rates', exact: true }));
    await visible(northRequired.getByText('Standard', { exact: true }));
    await visible(northRequired.getByText('7/12', { exact: true }));
    await activate(policy.getByRole('tab', { name: 'Saved rules', exact: true }));
    await activate(policy.getByRole('button', { name: 'Edit default rate', exact: true }));
    await visible(policy.getByText(/recalculates deposits from past tax records/));
    await dialogShot(policy, 'tax-policy-default-retroactive');
    await activate(policy.getByRole('button', { name: 'Close editor', exact: true }));

    // Ordinary desktop remains 1440px above. Independently check the rule
    // editor at a genuinely narrow viewport, with the current pointer mode.
    await page.setViewportSize({ width: 390, height: 844 });
    await activate(policy.getByRole('button', { name: 'Edit bracket rules', exact: true }));
    await visible(policy.getByLabel('Filter 1', { exact: true }));
    await visible(policy.getByLabel('Bracket 1', { exact: true }));
    await visible(policy.getByRole('button', { name: 'Move rule 2 up', exact: true }));
    await policy.getByLabel('Filter 1', { exact: true }).scrollIntoViewIfNeeded();
    await dialogShot(policy, touch ? 'tax-policy-rule-editor-touch' : 'tax-policy-rule-editor-narrow');
    await activate(policy.getByRole('button', { name: 'Close editor', exact: true }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await activate(policy.getByRole('button', { name: 'Close', exact: true }));
    await policy.waitFor({ state: 'hidden' });
    assert.equal(await selected.isChecked(), true);
    assert.equal(await northglass.getByRole('checkbox').isChecked(), true);

    // The configured report has all alliance nations, not just the period
    // dataset's selected population. Narrow the receipt population to Alder,
    // then apply rules explicitly to Northglass plus a vacation-mode member
    // through the report. Required report matching is not execution eligibility.
    await population.fill('92001');
    await population.press('Tab');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.waitForURL(url => url.hash.includes('nationList=92001'));
    await visible(page.getByRole('row').filter({ hasText: 'Total' }).getByText('1', { exact: true }));
    const filteredBefore = await api('tax_expense', { start: '30d', nationList: '92001' });
    await activate(policyButton);
    await activate(policy.getByRole('tab', { name: 'Required tax rates', exact: true }));
    const vacationRequired = policy.getByRole('row').filter({ hasText: 'Low Lantern' });
    await visible(northRequired.getByText('Standard', { exact: true }));
    await visible(vacationRequired.getByText('Growth', { exact: true }));
    const requiredNorthCheckbox = northRequired.getByRole('checkbox');
    const requiredVacationCheckbox = vacationRequired.getByRole('checkbox');
    await requiredNorthCheckbox.check();
    await requiredVacationCheckbox.check();
    await activate(policy.getByRole('tab', { name: 'Saved rules', exact: true }));
    await activate(policy.getByRole('tab', { name: 'Required tax rates', exact: true }));
    assert.equal(await requiredNorthCheckbox.isChecked(), true);
    assert.equal(await requiredVacationCheckbox.isChecked(), true);
    await dialogShot(policy, 'tax-required-report-selection');
    const reportCredit = policy.getByRole('button', { name: 'Change deposit credit', exact: true });
    await activate(reportCredit);
    await visible(creditDialog.getByText(/Northglass/));
    await visible(creditDialog.getByText(/Low Lantern/));
    assert.equal(await creditDialog.getByText(/Alder Reach/).count(), 0);
    await activate(creditDialog.getByRole('button', { name: 'Close', exact: true }));
    await creditDialog.waitFor({ state: 'hidden' });
    assert.equal(byCommand('nation set taxinternal').length, 1);
    const reportApply = policy.getByRole('button', { name: 'Apply tax rules', exact: true });
    await activate(reportApply);
    await visible(autoDialog.getByText(/Northglass/));
    await visible(autoDialog.getByText(/Low Lantern/));
    assert.equal(await autoDialog.getByText(/Alder Reach/).count(), 0);
    await dialogShot(autoDialog, 'tax-required-report-apply-review');
    await activate(autoDialog.getByRole('button', { name: 'Apply bracket rules', exact: true }));
    await visible(autoDialog.getByText(/Northglass.*moved city bracket to/).first());
    const reportAuto = byCommand('tax setnationbracketauto').at(-1);
    assert.equal(byCommand('tax setnationbracketauto').length, 2);
    assert.deepEqual(reportAuto.nations.split(',').map(Number).sort(), [92002, 92102]);
    assert.equal(reportAuto.ping, undefined);
    const reportReadback = (await api('query', { queries: JSON.stringify([['table', {
        type: 'DBNation', selection_str: '92001,92002,92003,92102', columns: ['{getid}', '{gettax_id}'],
    }]]) })).results[0].cells.slice(1);
    assert.deepEqual(reportReadback, [[92001, 97001], [92002, 97001], [92003, 97002], [92102, 97002]], 'unselected and VM nations do not receive automatic changes');
    await dialogShot(autoDialog, 'tax-required-report-partial-result');
    await activate(autoDialog.getByRole('button', { name: 'Close', exact: true }));
    await autoDialog.waitFor({ state: 'hidden' });
    assert.equal(await requiredNorthCheckbox.isChecked(), true);
    assert.equal(await requiredVacationCheckbox.isChecked(), true);

    await activate(policy.getByRole('tab', { name: 'Saved rules', exact: true }));
    const bracketPolicy = policy.locator('section').filter({ has: page.getByRole('heading', { name: 'In-game bracket rules', exact: true }) });
    await activate(bracketPolicy.getByRole('button', { name: 'Clear', exact: true }));
    await visible(bracketPolicy.getByRole('button', { name: 'Clear rules?', exact: true }));
    await activate(bracketPolicy.getByRole('button', { name: 'Cancel', exact: true }));
    assert.equal(byCommand('settings delete').length, 0);
    await activate(bracketPolicy.getByRole('button', { name: 'Clear', exact: true }));
    await activate(bracketPolicy.getByRole('button', { name: 'Clear rules?', exact: true }));
    await visible(bracketPolicy.getByText('No rules configured', { exact: true }));
    assert.equal(await page.getByRole('dialog', { name: 'Command result', exact: true }).isVisible(), false, 'clearing a rule must not replace the policy dialog');
    assert.equal(byCommand('settings delete').length, 1);
    assert.equal(byCommand('settings delete')[0].key, 'REQUIRED_TAX_BRACKET');
    assert.equal(northRate(await api('required_tax_rates', {}))[5], null);
    await activate(policy.getByRole('tab', { name: 'Required tax rates', exact: true }));
    await visible(northRequired.getByText('7/12', { exact: true }));
    await northRequired.getByText('Standard', { exact: true }).waitFor({ state: 'hidden' });
    await visible(northRequired.getByText('7/12', { exact: true }));
    await dialogShot(policy, 'tax-policy-cleared-report');
    await activate(policy.getByRole('button', { name: 'Close', exact: true }));
    await policy.waitFor({ state: 'hidden' });
    assert.deepEqual(await api('tax_expense', { start: '30d', nationList: '92001' }), filteredBefore);
    page.off('request', trackPolicy);

    // Narrow refinement uses the same applied dataset and retains uncommitted choices.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo(0, 0));
    await visible(refine);
    assert.match(await refine.innerText(), /Filters \(1\)/);
    const beforeRefine = page.url();
    await activate(refine);
    await visible(population);
    assert.equal(await population.inputValue(), '92001');
    await period.selectOption('custom');
    await visible(page.getByRole('group', { name: 'From', exact: true }));
    await period.selectOption('7d');
    await page.getByRole('checkbox', { name: 'Require grant tag' }).uncheck();
    await page.getByRole('checkbox', { name: 'Require account tag' }).uncheck();
    await page.getByRole('checkbox', { name: 'Require expiry/decay' }).uncheck();
    await page.getByRole('checkbox', { name: 'Include deposits' }).check();
    await shot('tax-narrow-refine');
    await activate(refine);
    assert.equal(page.url(), beforeRefine);
    assert.equal(await page.getByRole('checkbox', { name: 'Include deposits' }).isVisible(), false);
    await activate(refine);
    assert.equal(await page.getByRole('checkbox', { name: 'Include deposits' }).isChecked(), true);
    await activate(page.getByRole('button', { name: 'Apply', exact: true }));
    await page.waitForURL(url => ['start=7d', 'nationList=92001', 'dontRequireGrant=true', 'dontRequireTagged=true', 'dontRequireExpiry=true', 'includeDeposits=true'].every(value => url.hash.includes(value)));
    await page.getByRole('button', { name: 'Recovery', exact: true }).waitFor({ state: 'hidden' });
    await visible(totalButton);
    await visible(page.getByRole('row').filter({ hasText: 'Recovery' }));
    await visible(page.getByRole('row').filter({ hasText: 'Total' }).getByText('1', { exact: true }));
    await visible(refine.filter({ hasText: 'Filters (5)' }));
    assert.equal(await refine.getAttribute('aria-expanded'), 'false');
    await shot('tax-narrow-applied');
    await activate(page.getByRole('button', { name: 'Reset tax filters' }));
    await page.waitForURL(url => !url.hash.includes('nationList') && !url.hash.includes('start=7d') && !url.hash.includes('includeDeposits'));
    await visible(page.getByRole('row').filter({ hasText: 'Total' }).getByText('4', { exact: true }));
    assert.equal(await period.inputValue(), '30d');
    await page.waitForFunction(() => document.querySelector('button[aria-label="Receipt and population filters"]')?.innerText.trim() === 'Filters');

    // A linked ordinary member does not acquire economics officer authority
    // merely by visiting the staff expense screen or editing a draft.
    await reset('member');
    const memberPermission = await api('permission', { command: 'nation set taxbracket' });
    assert.equal(memberPermission.success, false);
    for (const command of ['nation set taxinternal', 'nation set taxinternalauto', 'tax setnationbracketauto']) {
        assert.equal((await api('permission', { command })).success, false);
    }
    console.log('PASS tax comparison: preset/custom period and positive filters; configured/no-report and historical-only brackets; aligned resource and value comparison; shared filtered selection review/return; exact assignment and independent member inspection; retained history and current readback; independent current tax info; exact selected credit and automatic rule application; ordered configured policy editing and readback; report-only population selection, retained across tabs, application skipping VM, and narrow policy editor; compact applied refinement, all primary quantities at 390px and Net at 320px, exact value inspection and desktop order after resize');
}
