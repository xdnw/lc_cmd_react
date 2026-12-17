import assert from 'node:assert/strict';

// Source-shaped /deposits reset reaches the real command form and shared follow-on runner.
// Synthetic balances witness preview vs mutation; request counts witness no double submit.
export async function checkCommandLifecycle({ page, go, reset, visible, api, shot }) {
    const route = '/command/deposits%20reset';
    const requests = [];
    const transferRequests = [];
    const record = request => {
        const url = new URL(request.url());
        if (decodeURIComponent(url.pathname).replaceAll('/', ' ') === ' sse transfer warchest') transferRequests.push(url.pathname);
        if (decodeURIComponent(url.pathname).replaceAll('/', ' ') === ' sse deposits reset') {
            requests.push(Object.fromEntries(url.searchParams));
        }
    };
    page.on('request', record);
    const inputMode = await page.context().newCDPSession(page);
    const useTouch = enabled => inputMode.send('Emulation.setTouchEmulationEnabled', { enabled });
    try {
        const runButton = page.getByRole('button', { name: /^Run \(/ });
        const confirmButton = page.getByRole('button', { name: 'Confirm', exact: true });
        const open = async nation => {
            // Reload the command draft explicitly between independent synthetic cases.
            await go(route);
            await page.reload();
            const nationInput = page.locator('[data-arg-name="nations"]').locator('input:visible,textarea:visible').first();
            await nationInput.fill('nation:' + nation);
            await nationInput.press('Tab');
        };
        const review = async nation => {
            await open(nation);
            await runButton.evaluate(button => { button.click(); button.click(); });
            await visible(page.getByText('Please wait...', { exact: true }));
            assert.ok(await runButton.isDisabled(), 'progress output must not end pending state');
            await visible(page.locator('.embedTitle').getByText(/Reset deposits for/));
            await visible(page.getByText('transaction.txt', { exact: true }));
            await visible(confirmButton);
            assert.ok(await confirmButton.isDisabled(), 'review button must wait for the remaining preview output');
            await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Confirm' && !button.disabled));
            await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent?.trim() === 'Run' && !button.disabled));
        };
        const forcedCount = () => requests.filter(request => request.force?.toLowerCase() === 'true').length;
        const reviewCount = () => requests.length - forcedCount();

        await useTouch(false);
        await page.setViewportSize({ width: 1440, height: 900 });
        await reset('member');
        // Ordinary read and a non-consuming navigation button share the same
        // response renderer, without turning the read into a confirmation.
        // Enter from Home before the shortest ordinary command; retain optional date and literal syntax.
        await go('/home');
        const homeSearch = page.getByRole('searchbox',{name:'Find a tool or command',exact:true});
        await homeSearch.fill('/me');
        await page.getByRole('button',{name:'/me',exact:true}).click();
        const meEditor = page.getByRole('dialog',{name:'/me',exact:true});
        await visible(meEditor);
        await meEditor.getByRole('button',{name:'Run',exact:true}).waitFor({state:'visible'});
        await page.waitForTimeout(250); // let the dialog's entry animation settle for visual inspection
        await shot('command-launcher-me');
        await meEditor.getByText('Syntax & shortcuts',{exact:true}).click();
        await visible(meEditor.getByRole('button',{name:'Copy command'}));
        await meEditor.getByText('Syntax & shortcuts',{exact:true}).click();
        await meEditor.getByRole('button',{name:'Run',exact:true}).click();
        await visible(meEditor.locator('.embedTitle').getByText('Alder Reach',{exact:true}));
        await shot('command-launcher-me-result');
        await meEditor.getByRole('button',{name:'Close',exact:true}).click();
        await meEditor.waitFor({state:'hidden'});
        // A real multi-argument read: list the chosen nation using the optional list flag.
        await homeSearch.fill('/who');
        await page.getByRole('button',{name:'/who',exact:true}).click();
        const whoEditor = page.getByRole('dialog',{name:'/who',exact:true});
        await visible(whoEditor);
        const subject = whoEditor.locator('[data-arg-name="nationOrAlliances"]').locator('input:visible,textarea:visible').first();
        await subject.fill('nation:92003');
        await subject.press('Tab');
        await whoEditor.getByLabel('Optional arguments').selectOption('arg:list');
        await whoEditor.getByRole('radiogroup',{name:'list',exact:true}).getByRole('radio',{name:'True',exact:true}).click();
        await whoEditor.getByRole('button',{name:'Run',exact:true}).click();
        await visible(whoEditor.locator('.embedTitle').getByText(/Meridian Vale\(1\/1\)/));
        await shot('command-launcher-who-list');
        await whoEditor.getByRole('button',{name:'Close',exact:true}).click();
        await whoEditor.waitFor({state:'hidden'});
        // A real result-local continuation replaces the contained editor.
        // The new command's bound subject must not inherit the old result or
        // command store; closing it still returns to the original member activity.
        const memberLink = page.getByRole('link',{name:'Member Overview',exact:true}).first();
        if (!await memberLink.isVisible()) await page.getByRole('button',{name:'Member',exact:true}).click();
        await memberLink.click();
        await visible(page.getByRole('region',{name:'Member overview'}));
        // The initial war read chooses the actual member layout. Wait for it
        // before asserting return to a still-mounted action (not a removed node).
        await visible(page.getByText('2 Active Wars',{exact:true}));
        const memberRoute = page.url();
        const stockpileLaunch = page.getByRole('button',{name:'My stockpile',exact:true}).first();
        await stockpileLaunch.click();
        const stockpile = page.getByRole('dialog',{name:'/nation stockpile',exact:true});
        await visible(stockpile);
        // A portaled nation suggestion can cover Run; use the reachable keyboard control.
        await stockpile.getByRole('button',{name:'Run',exact:true}).focus();
        await stockpile.getByRole('button',{name:'Run',exact:true}).press('Enter');
        await visible(stockpile.getByRole('region',{name:'Stockpile and warchest'}));
        await stockpile.getByRole('button',{name:'Warchest transfer',exact:true}).click();
        const transfer = page.getByRole('dialog',{name:'/transfer warchest',exact:true});
        await visible(transfer);
        const receiver = transfer.locator('[data-arg-name="nations"] input:visible').first();
        assert.match(await receiver.inputValue(),/92001/);
        assert.equal(await transfer.getByRole('region',{name:'Stockpile and warchest'}).count(),0);
        assert.equal(await transfer.getByText('Previous inputs',{exact:true}).count(),0);
        await transfer.getByText('Syntax & shortcuts',{exact:true}).click();
        const transferSyntax = await transfer.locator('details[open] p').filter({hasText:'/transfer warchest'}).textContent();
        assert.match(transferSyntax,/nations:.*92001/);
        assert.doesNotMatch(transferSyntax,/nationOrAlliance:/);
        await transfer.getByText('Syntax & shortcuts',{exact:true}).click();
        assert.equal(await page.getByRole('dialog').count(),1);
        await shot('command-replacement-warchest');
        await transfer.getByRole('button',{name:'Close',exact:true}).click();
        await transfer.waitFor({state:'hidden'});
        assert.equal(page.url(),memberRoute);
        await page.waitForFunction(el=>document.activeElement===el,await stockpileLaunch.elementHandle());
        await page.goForward();
        await visible(transfer);
        assert.match(await receiver.inputValue(),/92001/);
        await page.goBack();
        await transfer.waitFor({state:'hidden'});
        assert.equal(transferRequests.length,0,'replacing and returning must not execute transfer');
        await go('/command/me');
        await runButton.click();
        await visible(page.locator('.embedTitle').getByText('Alder Reach', { exact: true }));
        const alliance = page.getByRole('button', { name: 'Alliance', exact: true });
        await alliance.click();
        await visible(page.locator('.embedTitle').getByText('Copper Coast', { exact: true }));
        await visible(page.locator('.embedTitle').getByText('Alder Reach', { exact: true }));
        await shot('command-ordinary-follow-on');
        await open(92001);
        await runButton.click();
        await visible(page.getByText(/No permission: Requires ECON/));
        assert.equal((await api('balance')).total[0], 12850000);
        assert.equal(forcedCount(), 0);
        await shot('command-denied');

        await reset('officer');
        const before = await api('balance', { nation: '92001' });
        const countBefore = reviewCount();
        await review(92001);
        assert.equal(reviewCount(), countBefore + 1, 'duplicate submit must not send a second preview');
        assert.equal(forcedCount(), 0);
        assert.deepEqual((await api('balance', { nation: '92001' })).total, before.total, 'preview must not execute');
        assert.equal(await page.getByText('Please wait...', { exact: true }).count(), 0);
        assert.equal(await page.locator('.messageContent').filter({ hasText: 'Total Net' }).count(), 0, 'echo must not duplicate review');
        // The full page and dialog must both disable the old decision on correction.
        const pageDraft = page.locator('[data-arg-name="nations"]').locator('input:visible,textarea:visible').first();
        await pageDraft.fill('nation:92002');
        await pageDraft.press('Tab');
        await visible(page.getByText('Inputs changed. Run again.',{exact:true}));
        assert.ok(await confirmButton.isDisabled());
        assert.equal(forcedCount(),0);
        await pageDraft.fill('nation:92001');
        await pageDraft.press('Tab');
        await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Confirm'&&!b.disabled));
        await confirmButton.scrollIntoViewIfNeeded();
        await shot('command-confirmation');
        await confirmButton.evaluate(button => { button.click(); button.click(); });
        await visible(page.getByText(/Resetting deposits for/));
        assert.equal(forcedCount(), 1, 'duplicate confirmation must send exactly one forced command');
        assert.match(requests.find(request => request.force?.toLowerCase() === 'true').nations, /92001/);
        assert.equal((await api('balance', { nation: '92001' })).total[0], 0);
        await visible(page.getByText('Reviewed request', { exact: true }));
        assert.equal(await page.getByText('Please wait...', { exact: true }).count(), 0);
        await page.getByText('Reviewed request', { exact: true }).click();
        await visible(page.getByText('transaction.txt', { exact: true }));
        await page.getByText('Reviewed request', { exact: true }).click();
        await shot('command-confirmed-output');

        await useTouch(true);
        await page.setViewportSize({ width: 390, height: 844 });
        await review(92002);
        assert.equal((await api('balance')).total[0], 35200000);
        await confirmButton.tap();
        await visible(page.getByText(/interrupted|outcome unknown|check.*before retry/i));
        assert.equal(forcedCount(), 2, 'interruption must not retry automatically');
        assert.equal((await api('balance')).total[0], 0, 'interruption may occur after the backend already changed state');
        await shot('command-interrupted-narrow');
        // Continue as a player would after uncertain execution: inspect the actual bank page.
        await go('/balance/self');
        const moneyRow = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^Money(?: balance breakdown)?$/ }) });
        await visible(moneyRow.getByRole('cell', { name: '$0', exact: true }));
        assert.equal(forcedCount(), 2);
        await shot('command-readback-narrow');
        await useTouch(false);
        await page.setViewportSize({ width: 1440, height: 900 });
        await reset('officer');
        // Enter through the current Home command search, not a direct command URL.
        const search = page.getByRole('searchbox',{name:'Find a tool or command',exact:true});
        await search.fill('/infra cost');
        await page.getByRole('button',{name:'/infra cost',exact:true}).click();
        const calculator = page.getByRole('dialog',{name:'/infra cost',exact:true});
        await visible(calculator);
        await calculator.locator('[data-arg-name="currentInfra"] input').first().fill('1000');
        await calculator.locator('[data-arg-name="maxInfra"] input').first().fill('1200');
        await calculator.getByRole('button',{name:'Run',exact:true}).click();
        await visible(calculator.getByText('$1,286,219',{exact:true}));
        // Result must belong to the active editor, not a second modal behind it.
        assert.equal(await page.getByRole('dialog',{name:'Command result',exact:true}).count(),0);
        await shot('command-launcher-calculation');
        const maxInfra = calculator.locator('[data-arg-name="maxInfra"] input').first();
        await maxInfra.fill('20001');
        await visible(calculator.getByText('Previous inputs', {exact:true}));
        await calculator.getByRole('button',{name:'Run',exact:true}).click();
        await visible(calculator.getByText(/Infra cannot exceed/));
        assert.equal(await calculator.getByText('$1,286,219',{exact:true}).count(),0);
        await maxInfra.fill('1200');
        await calculator.getByRole('button',{name:'Run',exact:true}).click();
        await visible(calculator.getByText('$1,286,219',{exact:true}));
        await calculator.getByRole('button',{name:'Close',exact:true}).click();
        await calculator.waitFor({state:'hidden'});
        // The chooser is an entry of its own: return restores the query,
        // Forward restores the edited command, and expansion preserves the draft
        // while Back returns to the contained command rather than Home.
        const launcher = page.getByRole('button',{name:'Browse commands',exact:true});
        await launcher.click();
        const chooser = page.getByRole('dialog',{name:'Commands',exact:true});
        const chooserSearch = chooser.getByRole('combobox',{name:'Command launcher search'});
        await chooserSearch.fill('/infra cost');
        await chooser.getByRole('option').filter({has:page.getByText('/infra cost',{exact:true})}).click();
        await visible(calculator);
        await calculator.locator('[data-arg-name="currentInfra"] input').first().fill('1000');
        await calculator.locator('[data-arg-name="maxInfra"] input').first().fill('1200');
        await calculator.getByRole('button',{name:'Return to command list',exact:true}).click();
        await visible(chooser);
        assert.equal(await chooserSearch.inputValue(),'/infra cost');
        await page.goForward();
        await visible(calculator);
        assert.equal(await calculator.locator('[data-arg-name="maxInfra"] input').first().inputValue(),'1200');
        await calculator.getByRole('button',{name:'Open /infra cost page',exact:true}).click();
        await page.waitForURL(url=>decodeURIComponent(url.hash)==='#/command/infra cost');
        await calculator.waitFor({state:'hidden'});
        assert.equal(await page.locator('[data-arg-name="maxInfra"] input:visible').first().inputValue(),'1200');
        await shot('command-expanded-calculator');
        await page.goBack();
        await visible(calculator);
        assert.equal(await calculator.locator('[data-arg-name="maxInfra"] input').first().inputValue(),'1200');
        await calculator.getByRole('button',{name:'Close',exact:true}).click();
        await calculator.waitFor({state:'hidden'});
        assert.ok(page.url().endsWith('/home'));
        await page.waitForFunction(el=>document.activeElement===el,await launcher.elementHandle());
        await useTouch(true);
        await page.setViewportSize({width:390,height:844});
        await search.fill('/deposits reset');
        await page.getByRole('button',{name:'/deposits reset',exact:true}).tap();
        const editor = page.getByRole('dialog',{name:'/deposits reset',exact:true});
        await visible(editor);
        const draft = editor.locator('[data-arg-name="nations"]').locator('input:visible,textarea:visible').first();
        const executeDraft = editor.getByRole('button',{name:'Run',exact:true});
        const confirmDraft = editor.getByRole('button',{name:'Confirm',exact:true});
        await draft.fill('nation:92002');
        await draft.press('Tab');
        await executeDraft.tap();
        await visible(editor.getByText('transaction.txt',{exact:true}));
        await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Confirm'&&!b.disabled));
        // The real review stays in reading order; scroll through the exact amount to its
        // decision rather than pinning Confirm above partially hidden financial data.
        await shot('command-launcher-review-start-narrow');
        await confirmDraft.scrollIntoViewIfNeeded();
        await shot('command-launcher-review-narrow');
        // Leave the unconfirmed review on touch; history may restore the draft
        // but not an executable response from the discarded editor.
        const beforeAbandon = await api('balance',{nation:'92002'});
        const previewCount = reviewCount();
        await editor.getByRole('button',{name:'Close',exact:true}).tap();
        await editor.waitFor({state:'hidden'});
        assert.equal(forcedCount(),2);
        await page.goForward();
        await visible(editor);
        assert.equal(await draft.inputValue(),'nation:92002');
        assert.equal(await confirmDraft.count(),0);
        assert.equal(reviewCount(),previewCount);
        assert.deepEqual((await api('balance',{nation:'92002'})).total,beforeAbandon.total);
        // The restored input auto-focuses and may show nation suggestions over
        // the action row. Tap the title to leave that popup, then run deliberately.
        await editor.getByRole('heading',{name:'/deposits reset',exact:true}).tap();
        await executeDraft.tap();
        await visible(editor.getByText('transaction.txt',{exact:true}));
        await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Confirm'&&!b.disabled));
        await draft.fill('nation:92001');
        await draft.press('Tab');
        await visible(editor.getByText('Inputs changed. Run again.', {exact:true}));
        assert.ok(await confirmDraft.isDisabled(), 'edited draft must not reuse prior review');
        await editor.getByRole('button',{name:'Run again',exact:true}).tap();
        await visible(editor.locator('.embedTitle').getByText(/Reset deposits for/));
        await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent?.trim()==='Confirm'&&!b.disabled));
        await confirmDraft.tap();
        await visible(editor.getByText(/Resetting deposits for/));
        assert.equal(forcedCount(),3);
        assert.match(requests.filter(r=>r.force?.toLowerCase()==='true').at(-1).nations,/92001/);
        assert.equal((await api('balance',{nation:'92001'})).total[0],0);
        await shot('command-launcher-confirmed-narrow');
        await editor.getByRole('button',{name:'Close',exact:true}).tap();
        await editor.waitFor({state:'hidden'});
        assert.ok(page.url().endsWith('/home'), 'closing command returns to the originating activity');
        await page.setViewportSize({width:1440,height:900});
        console.log('PASS real command preview, explicit confirmation, denial, duplicate guards and interrupted outcome with synthetic readback');
    } finally {
        page.off('request', record);
        await useTouch(true);
        await inputMode.detach();
        await page.setViewportSize({ width: 1440, height: 900 });
    }
}
