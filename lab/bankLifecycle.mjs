import assert from 'node:assert/strict';
import { checkDepositLifecycle } from './depositLifecycle.mjs';

export async function checkBankLifecycle({page,go,visible,api,shot}) {
    // Start from normal member banking, warm the actual records view before writing.
    await go('/guild_member');
    await page.getByRole('link',{name:'My bank',exact:true}).click();
    await visible(page.getByText(/12,850,000/));
    assert.equal(await page.getByRole('button',{name:'Withdraw',exact:true}).count(),0,'empty draft should not present a withdrawal review');
    await shot('06-holdings');
    await checkDepositLifecycle({page,visible,api,shot});
    // This is an own-account check and claim using the actual command runner.
    // The fixture holds are separate from the ledger and no hosted API is used.
    const escrowRequests = [];
    const recordEscrow = request => {
        const url = new URL(request.url());
        if (decodeURIComponent(url.pathname) === '/sse/escrow withdraw') escrowRequests.push(Object.fromEntries(url.searchParams));
    };
    page.on('request', recordEscrow);
    await page.getByRole('button',{name:'Check held funds',exact:true}).click();
    await visible(page.getByRole('heading',{name:'Held funds',exact:true}));
    await visible(page.getByText('$75,000',{exact:true}));
    await shot('06-held-funds');
    await page.getByRole('button',{name:'Review claim',exact:true}).click();
    await visible(page.getByText('Send escrowed to Alder Reach',{exact:true}));
    assert.deepEqual(escrowRequests[0],{receiver:'nation:92001',amount:'{money=75000,food=20}'});
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(escrowRequests.length,1);
    await page.getByRole('button',{name:'Run again',exact:true}).click();
    await page.getByRole('button',{name:'Confirm',exact:true}).click();
    await visible(page.getByText('Escrow SUCCESS',{exact:true}));
    assert.equal(escrowRequests.length,3);
    assert.deepEqual(escrowRequests[2],{receiver:'nation:92001',amount:'{money=75000,food=20}',force:'true'});
    await page.getByRole('button',{name:'Refresh held funds',exact:true}).click();
    await visible(page.getByText('No held funds reported.',{exact:true}));
    assert.equal(await page.getByRole('button',{name:'Review claim',exact:true}).count(),0);
    page.off('request', recordEscrow);
    console.log('PASS self held funds check, cancel, reviewed claim and empty readback');
    await page.getByRole('button',{name:'Compare balance breakdown'}).click();
    const matrix = page.getByRole('dialog',{name:'Balance breakdown'});
    await visible(matrix.getByText('-$4,000,000',{exact:true}));
    await visible(matrix.getByText('(excluded)',{exact:true}));
    await visible(matrix.getByRole('rowheader',{name:'Aluminum',exact:true}));
    await matrix.evaluate(async dialog=>{await Promise.allSettled(dialog.getAnimations().map(animation=>animation.finished));});
    await shot('06a-comparative-balance');
    await matrix.getByRole('button',{name:'Close',exact:true}).click();
    const breakdown = page.getByRole('button',{name:'Money balance breakdown',exact:true});
    await breakdown.click();
    await visible(page.getByText('-$4,000,000',{exact:true}));
    await shot('06a-money-breakdown');
    await breakdown.click();
    await page.getByRole('link',{name:/transaction records/i}).click();
    await visible(page.getByText('3 records',{exact:true}));
    await page.goBack();
    const money = page.getByRole('textbox',{name:'Withdraw Money',exact:true}).or(page.getByRole('spinbutton',{name:'Withdraw Money',exact:true}));
    const food = page.getByRole('textbox',{name:'Withdraw Food',exact:true}).or(page.getByRole('spinbutton',{name:'Withdraw Food',exact:true}));
    const steel = page.getByRole('textbox',{name:'Withdraw Steel',exact:true}).or(page.getByRole('spinbutton',{name:'Withdraw Steel',exact:true}));
    const submit = page.getByRole('button',{name:'Withdraw',exact:true});
    await visible(money);
    const withdrawalPosts = [];
    const recordWithdrawal = request => {
        if (new URL(request.url()).pathname === '/api/withdraw') {
            withdrawalPosts.push(Object.fromEntries(new URLSearchParams(request.postData() ?? '')));
        }
    };
    page.on('request',recordWithdrawal);

    // Source-shaped non-success result despite a valid personal ledger sum.
    await steel.fill('100');
    await submit.click();
    await visible(page.getByRole('alert').filter({hasText:/Insufficient funds/i}));
    assert.equal(Number(await steel.inputValue()),100);
    assert.equal((await api('balance')).total[11],1400);
    assert.equal((await api('records')).cells.length,4);
    await shot('06b-withdraw-failed');
    await steel.fill('');
    // Edit the same draft twice before submit: only the actual final amount travels.
    // A known calculation vector can be pasted, then corrected without a second form.
    // Dispatch a real DOM paste event with a synthetic clipboard to avoid modifying the host clipboard.
    await money.focus();
    await money.evaluate(input => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain','{money=200000,food=30}');
        input.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
    });
    const pasteDialog = page.getByRole('dialog',{name:'Paste withdrawal amounts'});
    await visible(pasteDialog);
    assert.equal(await page.getByLabel('Resource amounts to paste').inputValue(),'{money=200000,food=30}');
    await pasteDialog.evaluate(async dialog => { await Promise.allSettled(dialog.getAnimations().map(animation=>animation.finished)); });
    await shot('06b1-paste-dialog');
    await page.getByRole('button',{name:'Replace amounts',exact:true}).click();
    assert.equal(Number((await money.inputValue()).replaceAll(',','')),200000);
    assert.equal(Number(await food.inputValue()),30);
    await money.fill('250,000');
    await food.click();
    assert.equal(await money.inputValue(),'250,000','blurred amount retains grouping');
    await shot('06c-withdraw-review');
    // Both click requests must converge to one pending operation.
    await submit.dblclick();
    await visible(page.getByRole('alert').filter({hasText:/successfully transferred funds/i}));
    await visible(page.getByText(/12,600,000/));
    assert.equal(withdrawalPosts.length,2);
    assert.match(withdrawalPosts[1].receiver,/^(?:nation:)?92001$/i);
    assert.match(withdrawalPosts[1].note,/^#?deposit$/i);
    assert.deepEqual(Object.fromEntries(Object.entries(JSON.parse(withdrawalPosts[1].amount)).map(([k,v])=>[k.toUpperCase(),v])),{MONEY:250000,FOOD:30});
    const firstWithdrawal = await api('balance');
    assert.equal(firstWithdrawal.total[0],12600000); assert.equal(firstWithdrawal.total[2],5670);
    assert.equal((await api('records')).cells.length,5);
    assert.equal(await submit.count(),0,'completed withdrawal should remove the cleared review');
    await shot('06d-withdraw-success');
    // Deliberately enter an identical vector again. It is a new withdrawal,
    // not a read-cache hit or one operation deduplicated across completed submits.
    await money.fill('250000'); await food.fill('30');
    await submit.click();
    await visible(page.getByText(/12,350,000/));
    assert.equal(withdrawalPosts.length,3);
    assert.deepEqual(withdrawalPosts[1],withdrawalPosts[2]);
    const secondWithdrawal = await api('balance');
    assert.equal(secondWithdrawal.total[0],12350000); assert.equal(secondWithdrawal.total[2],5640);
    assert.equal((await api('records')).cells.length,6);
    await page.getByRole('link',{name:/transaction records/i}).click();
    await visible(page.getByText('5 records',{exact:true}));
    const ledger = page.getByRole('table');
    await visible(ledger.getByText('$250,000',{exact:true}));
    assert.equal(await ledger.getByText('$250,000',{exact:true}).count(),2,'both identical withdrawals must be present in refreshed history');
    await shot('06e-withdraw-records');
    const ledgerViewport = page.viewportSize();
    await page.setViewportSize({width:390,height:844});
    await shot('06e-withdraw-records-phone');
    const narrowComparison = await ledger.evaluate(table => {
        const host = table.parentElement.getBoundingClientRect();
        return ["Party", "Direction", "Date (UTC)", "Money"].map(label => {
            const header = [...table.tHead.rows[0].cells].find(cell => cell.querySelector("button")?.title === label);
            const bounds = header?.getBoundingClientRect();
            return Boolean(bounds && bounds.left >= host.left-1 && bounds.right <= host.right+1);
        });
    });
    assert.ok(narrowComparison.every(Boolean), 'party, direction, date and money must fit the phone comparison');
    if (ledgerViewport) await page.setViewportSize(ledgerViewport);
    // Return normally from records and exercise the incomplete route outcome.
    await page.goBack();
    await visible(money);
    await money.fill('12345'); await food.fill('17');
    await submit.click();
    const incomplete = page.getByRole('alert').filter({hasText:'Transfer incomplete'});
    await visible(incomplete.getByText('Requested amount',{exact:true}));
    await visible(incomplete.getByText('$12,345',{exact:true}));
    await visible(incomplete.getByText(/delivery to Alder Reach is not confirmed/));
    assert.equal(await money.inputValue(),'');
    assert.equal(await money.isDisabled(),true);
    assert.equal(withdrawalPosts.length,4);
    assert.equal((await api('records')).cells.length,6,'fixture has no confirmed final recipient record');
    await visible(page.getByRole('link',{name:'Check transactions',exact:true}));
    await page.getByRole('button',{name:'I checked the records',exact:true}).scrollIntoViewIfNeeded();
    await shot('06f-incomplete-transfer');
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'I checked the records',exact:true}).scrollIntoViewIfNeeded();
    await shot('06f-incomplete-transfer-phone');
    const check = page.getByRole('button',{name:'I checked the records',exact:true});
    await check.click();
    assert.equal(await money.isDisabled(),false);
    assert.equal(withdrawalPosts.length,4,'checking records must not retry');
    if (ledgerViewport) await page.setViewportSize(ledgerViewport);
    page.off('request',recordWithdrawal);
    console.log('PASS bank from Member Overview, backend failure/draft, paste + edited multi-resource amount, double click, deliberate identical repeat, refreshed balance/records');
}

export async function checkNarrowBank({page,visible,shot}) {
    await page.getByRole('link',{name:'My bank',exact:true}).click();
    await visible(page.getByText(/35,200,000/));
    for (const locator of [page.getByRole('button',{name:'Paste amounts',exact:true}), page.getByRole('button',{name:'Clear withdrawal amounts',exact:true}), page.getByRole('button',{name:/Use Money balance/})]) {
        const bounds = await locator.boundingBox();
        assert.ok(bounds && bounds.x>=0 && bounds.x+bounds.width<=390, 'bank header/balance control clipped horizontally');
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false,'bank creates horizontal overflow');
    const firstResource = await page.getByLabel('Withdraw Money',{exact:true}).boundingBox();
    console.log('Narrow bank first amount y=' + firstResource?.y);
    await shot('10b-narrow-bank');
    const compare = page.getByRole('button',{name:'Compare balance breakdown'});
    const touch = await page.evaluate(()=>navigator.maxTouchPoints>0);
    await (touch ? compare.tap() : compare.click());
    const matrix = page.getByRole('dialog',{name:'Balance breakdown'});
    const scrollRegion = matrix.getByRole('region',{name:'Balance by resource and category'});
    await visible(scrollRegion);
    await matrix.evaluate(async dialog=>{await Promise.allSettled(dialog.getAnimations().map(animation=>animation.finished));});
    await shot('10b-narrow-comparison');
    await scrollRegion.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
    await visible(matrix.getByText('-$9,000,000',{exact:true}));
    await shot('10b-narrow-comparison-scrolled');
    assert.equal(await matrix.evaluate(el=>el.scrollWidth>el.clientWidth+2),false,'comparison overflow escaped its scroll region');
    const close = matrix.getByRole('button',{name:'Close',exact:true});
    await (touch ? close.tap() : close.click());
    await page.getByRole('button',{name:'Paste amounts',exact:true}).click();
    await page.getByLabel('Resource amounts to paste').fill('{money=125000,steel=25}');
    await page.getByRole('dialog',{name:'Paste withdrawal amounts'}).evaluate(async dialog => { await Promise.allSettled(dialog.getAnimations().map(animation=>animation.finished)); });
    await shot('10b0a-narrow-paste-dialog');
    await page.getByRole('button',{name:'Close',exact:true}).click();
    const breakdown = page.getByRole('button',{name:'Money balance breakdown',exact:true});
    await breakdown.click();
    await visible(page.getByText('-$9,000,000',{exact:true}));
    await shot('10b0-narrow-breakdown');
    await breakdown.click();
    await page.getByLabel('Withdraw Money',{exact:true}).fill('125000');
    const topReview = page.getByRole('button',{name:'Review (1)',exact:true});
    await visible(topReview);
    const topBounds = await topReview.boundingBox();
    assert.ok(topBounds && topBounds.y>=0 && topBounds.y+topBounds.height<=844,'review shortcut must already be visible while editing the top rows');
    await shot('10b1-narrow-sticky-top');
    const steel = page.getByLabel('Withdraw Steel',{exact:true});
    await steel.evaluate(node=>node.scrollIntoView({block:'center',behavior:'auto'}));
    await steel.click();
    await steel.fill('25');
    assert.equal(await page.getByLabel('Withdraw Money',{exact:true}).inputValue(),'125,000','blur formats money on narrow screen');
    const steelBounds = await steel.boundingBox();
    assert.ok(steelBounds && steelBounds.x>=0 && steelBounds.x+steelBounds.width<=390 && steelBounds.y>=0 && steelBounds.y+steelBounds.height<=844,'lower editor must fit viewport after click');
    const lowerReview = page.getByRole('button',{name:'Review (2)',exact:true});
    await visible(lowerReview);
    const lowerBounds = await lowerReview.boundingBox();
    assert.ok(lowerBounds && lowerBounds.y>=0 && lowerBounds.y+lowerBounds.height<=844,'review shortcut must remain in viewport while editing lower rows');
    await shot('10b2-narrow-sticky-lower');
    await lowerReview.click();
    await visible(page.getByRole('button',{name:'Withdraw',exact:true}));
    // The visible jump should actually bring the review into the viewport.
    const submitBounds = await page.getByRole('button',{name:'Withdraw',exact:true}).boundingBox();
    assert.ok(submitBounds && submitBounds.y>=0 && submitBounds.y+submitBounds.height<=844);
    await shot('10c-narrow-bank-review');
    if (process.env.LAB_BANK_RESOLUTION === "1") {
        const posts = [];
        page.on("request", request => {
            const url = new URL(request.url());
            if (decodeURIComponent(url.pathname) === "/sse/bank unlocktransfers" || decodeURIComponent(url.pathname) === "/sse/deposits convert" || url.pathname === "/api/withdraw") posts.push({ path: decodeURIComponent(url.pathname), args: Object.fromEntries(url.searchParams) });
        });
        await page.getByRole("button", {name:"Withdraw",exact:true}).click();
        await visible(page.getByRole("heading",{name:"Transfers locked",exact:true}));
        await visible(page.getByText("A server admin must unlock Northglass’s account after a transfer error."));
        const remedy = page.getByRole("button",{name:"Unlock transfers",exact:true});
        await visible(remedy);
        await shot("bank-lock-blocker");
        const detail = page.locator("details").filter({hasText:"Server response"});
        assert.equal(await detail.evaluate(node=>node.open),false);
        await detail.locator("summary").click();
        await visible(detail.getByText(/nationorallianceorguild: 92002/));
        await detail.locator("summary").click();
        await remedy.click();
        const dialog = page.getByRole("dialog").last();
        await visible(dialog.getByRole("button",{name:"Review unlock",exact:true}));
        assert.equal(posts.filter(p=>p.path.includes("unlocktransfers")).length,0);
        await dialog.getByRole("button",{name:"Review unlock",exact:true}).click();
        await dialog.getByRole("button",{name:"Unlock transfers",exact:true}).click();
        await visible(dialog.getByText(/Enabled transfers for/));
        const unlocks = posts.filter(p=>p.path.includes("unlocktransfers"));
        assert.equal(unlocks.length,1);
        assert.deepEqual(unlocks[0].args,{nationOrAllianceOrGuild:"nation:92002"});
        await shot("bank-targeted-unlock-result");
        await dialog.getByRole("button",{name:"Close",exact:true}).click();
        assert.equal(Number((await page.getByLabel("Withdraw Money").inputValue()).replaceAll(",","")),125000);
        assert.equal(posts.filter(p=>p.path === "/api/withdraw").length,1,"unlock must not retry withdrawal");
        await page.getByRole("button",{name:"Withdraw",exact:true}).click();
        await visible(page.getByRole("alert").filter({hasText:/successfully transferred funds/i}));
        await page.getByLabel("Withdraw Food").fill("20000");
        await page.getByRole("button",{name:"Withdraw",exact:true}).click();
        await visible(page.getByRole("alert").filter({hasText:/ALLOW_NEGATIVE_RESOURCES.*is disabled/}));
        await visible(page.getByRole("link",{name:"Negative resource balances"}));
        await shot("bank-conversion-blocker");
        await page.getByRole("button",{name:"Convert deposits",exact:true}).click();
        const conversion = page.getByRole("dialog").last();
        await visible(conversion.locator('[data-arg-name="mode"]'));
        await conversion.evaluate(async dialog=>{await Promise.allSettled(dialog.getAnimations().map(animation=>animation.finished));});
        await shot("bank-conversion-editor");
        assert.equal(posts.filter(p=>p.path.includes("deposits convert")).length,0);
        await conversion.locator('[data-arg-name="mode"] input').first().click();
        await page.getByRole("option",{name:"NEGATIVE",exact:true}).click();
        await conversion.getByRole("button",{name:"Review conversion",exact:true}).click();
        await visible(conversion.getByText("No deposits need to be adjusted (1 nations checked)"));
        const conversions = posts.filter(p=>p.path.includes("deposits convert"));
        assert.equal(conversions.length,1);
        assert.equal(conversions[0].args.nations,"nation:92002");
        assert.equal(conversions[0].args.mode,"NEGATIVE");
        assert.equal(conversions[0].args.force,undefined);
        await shot("bank-conversion-result");
        await conversion.getByRole("button",{name:"Close",exact:true}).click();
        assert.equal(Number((await page.getByLabel("Withdraw Food").inputValue()).replaceAll(",","")),20000);
        console.log("PASS targeted bank unlock, exact scope, no automatic retry, conversion and policy continuation with draft retained");
    }
}
