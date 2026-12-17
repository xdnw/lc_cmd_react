import assert from 'node:assert/strict';
import { unpack } from 'msgpackr';

export async function checkCommandAdapter({ page, context, origin, go, visible, shot }) {
    // Inspect the actual outgoing request as well as its rendered response; a seeded result alone
    // cannot distinguish omitted values from accidentally injected or discarded explicit ones.
    const commandRequest = async (path, act) => {
        const pendingRequest = page.waitForRequest(request => decodeURIComponent(new URL(request.url()).pathname.slice('/sse/'.length)).replaceAll('/', ' ') === path && new URL(request.url()).pathname.startsWith('/sse/'));
        await act();
        return Object.fromEntries(new URL((await pendingRequest).url()).searchParams);
    };
    const touch = await page.evaluate(()=>navigator.maxTouchPoints>0);
    const tap = target => touch ? target.tap() : target.click();
    const chooseOption = value => page.getByRole('combobox',{name:'Optional arguments',exact:true}).selectOption(value);
    const field = name => page.locator('[data-arg-name="'+name+'"]').locator('input,textarea').first();
    // Enter the ordinary alliance activity from signed-in Home.
    if (!page.url().endsWith('/home')) await go('/home');
    await page.getByRole('link',{name:'Your alliance: Copper Coast',exact:true}).click();
    await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
    const startUrl = page.url();
    const gameLink = page.getByRole('link',{name:'Open in P&W',exact:true});
    assert.equal(await gameLink.getAttribute('href'),'https://politicsandwar.com/alliance/id=91001');
    for (const [name, filter] of [['3 Members','#position>1,#vm_turns=0'],['2 Applicants','#position=1'],['3 Taxable','#isTaxable']]) {
        const href = await page.getByRole('link',{name,exact:true}).getAttribute('href');
        assert.match(href,/#\/view_table\?/);
        const params = new URLSearchParams(decodeURIComponent(href.split('?')[1]));
        assert.equal(params.get('type'),'DBNation');
        assert.equal(params.get('sel'),'AA:91001,'+filter);
    }
    const emulation = await context.newCDPSession(page);
    await emulation.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await shot('adapter-alliance-desktop');
    const inspect = async (capture, narrow=false) => {
        const actions = page.getByRole('button', {name:'Actions for Copper Coast',exact:true});
        await visible(actions);
        await tap(actions);
        const trigger = page.getByRole('button', { name:'Inspect alliance',exact:true });
        await visible(trigger);
        assert.deepEqual(await commandRequest('who', () => narrow?tap(trigger):trigger.click()), { nationOrAlliances:'AA:91001' });
        const details = page.getByRole('dialog',{name:'Alliance information',exact:true});
        await visible(details.locator('.embedTitle').getByText('Copper Coast',{exact:true}));
        await visible(details.getByText(/3 members .*2 applicants/));
        assert.equal(await details.getByRole('link',{name:'Politics & War',exact:true}).getAttribute('href'),'https://politicsandwar.com/alliance/id=91001');
        assert.equal(await details.getByRole('button',{name:'Create Coalition',exact:true}).count(),0);
        await visible(details.getByRole('link',{name:'Members',exact:true}));
        await visible(details.getByRole('button',{name:'Command options',exact:true}));
        // Capture the composed read rather than its enter animation.
        await details.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
        await shot(capture);
        if (!narrow) {
            // Continue from the report itself, not just a shortcut on the base alliance page.
            await details.getByRole('link',{name:'Members',exact:true}).click();
            await details.waitFor({state:'hidden'});
            await visible(page.getByText('Alder Reach',{exact:true}).and(page.locator(':visible')));
            assert.equal(await page.getByText('Low Lantern',{exact:true}).and(page.locator(':visible')).count(),0);
            await shot('adapter-alliance-members');
            await page.goBack();
            await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
        } else {
            await tap(details.getByRole('button',{name:'Close',exact:true}).last());
        }
        await details.waitFor({state:'hidden'});
        await visible(actions);
        assert.equal(page.url(),startUrl);
    };
    await inspect('adapter-alliance-read-desktop');
    await page.setViewportSize({width:390,height:844});
    await emulation.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await inspect('adapter-alliance-read-phone',true);
    await page.setViewportSize({width:1440,height:900});
    await emulation.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    // Shared chooser, exact alliance read through the ordinary profile entry.
    await page.getByRole('button',{name:'Actions for Copper Coast',exact:true}).click();
    const picker = page.getByRole('dialog',{name:'Copper Coast · Actions',exact:true});
    await visible(picker.getByRole('option',{name:'List treaties',exact:true}));
    await shot('adapter-alliance-actions');
    await picker.getByRole('option',{name:'List treaties',exact:true}).click();
    const treatyEditor = page.getByRole('dialog',{name:'List treaties · Copper Coast',exact:true});
    await visible(treatyEditor);
    assert.equal(await treatyEditor.locator('[data-arg-name="alliances"]').count(),0);
    assert.deepEqual(await commandRequest('alliance treaty list',()=>treatyEditor.getByRole('button',{name:'List treaties',exact:true}).click()),{alliances:'AA:91001'});
    await visible(treatyEditor.getByText(/Harbor Council/).first());
    await shot('adapter-alliance-treaty-result');
    await treatyEditor.getByRole('button',{name:'Close',exact:true}).click();
    await treatyEditor.waitFor({state:'hidden'});
    assert.equal(page.url(),startUrl);
    // Deliberate member continuation (a real table, with the same selection as its count).
    await page.getByRole('link',{name:'3 Members',exact:true}).click();
    await visible(page.getByText('Alder Reach',{exact:true}).and(page.locator(':visible')));
    assert.equal(await page.getByText('Low Lantern',{exact:true}).and(page.locator(':visible')).count(),0);
    assert.equal(await page.getByText('Fern Crossing',{exact:true}).and(page.locator(':visible')).count(),0);
    await shot('adapter-alliance-members');
    await page.goBack();
    await visible(page.getByRole('heading',{name:'Copper Coast',exact:true}));
    assert.equal(page.url(),startUrl);
    console.log('PASS contextual alliance read at desktop and phone widths, exact AA:id, game link, roster filters, member continuation and return');
    // Ordinary officer directory selection: one checked alliance is hidden by
    // filtering. Review and send the exact set, not the visible row or acting AA.
    await page.goto(origin + '/__lab');
    await page.getByRole('button',{name:/Rowan/}).click();
    await page.waitForURL('**/#/home');
    await page.locator('main').getByRole('link',{name:/^Alliances/}).click();
    const directory = page.getByRole('region',{name:'Alliance directory'});
    const searchAlliance = directory.getByRole('searchbox');
    await searchAlliance.fill('Harbor Council');
    await directory.getByRole('checkbox',{name:'Select Harbor Council',exact:true}).check();
    await searchAlliance.fill('Amber League');
    await directory.getByRole('checkbox',{name:'Select Amber League',exact:true}).check();
    await directory.getByRole('button',{name:'Actions for selected alliances',exact:true}).click();
    const groupPicker = page.getByRole('dialog',{name:'2 selected · Actions',exact:true});
    await visible(groupPicker.getByRole('option',{name:/Cancel treaties/}));
    await groupPicker.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    await shot('adapter-alliance-group-chooser');
    await groupPicker.getByRole('option',{name:/Cancel treaties/}).click();
    const cancelEditor = page.getByRole('dialog',{name:'Cancel treaties · 2 selected',exact:true});
    await visible(cancelEditor);
    assert.equal(await cancelEditor.locator('[data-arg-name="senders"]').count(),0);
    const actor = cancelEditor.getByRole('combobox',{name:'Acting alliance',exact:true});
    await actor.selectOption('AA:91001');
    await visible(cancelEditor.getByText('2 alliances',{exact:true}));
    await visible(cancelEditor.getByText('Harbor Council',{exact:true}));
    await visible(cancelEditor.getByText('Amber League',{exact:true}));
    let writes = 0;
    const countWrite = request => { if (decodeURIComponent(new URL(request.url()).pathname.slice('/sse/'.length)).replaceAll('/',' ') === 'alliance treaty cancel') writes++; };
    page.on('request',countWrite);
    await cancelEditor.getByRole('button',{name:'Review',exact:true}).click();
    assert.equal(writes,0);
    await shot('adapter-alliance-treaty-review');
    assert.deepEqual(await commandRequest('alliance treaty cancel',()=>cancelEditor.getByRole('button',{name:'Cancel treaties',exact:true}).click()),{senders:'AA:91002,AA:91100',actingAlliance:'AA:91001'});
    await visible(cancelEditor.getByText(/Cancelled:/));
    assert.equal(writes,1);
    page.off('request',countWrite);
    await shot('adapter-alliance-treaty-cancelled');
    await cancelEditor.getByRole('button',{name:'Close',exact:true}).click();
    await cancelEditor.waitFor({state:'hidden'});
    assert.equal(await directory.getByRole('checkbox',{name:'Deselect Amber League',exact:true}).isChecked(),true);
    assert.equal(await searchAlliance.inputValue(),'Amber League');
    console.log('PASS exact selected alliance treaty review, one acting alliance, hidden checks and return');
    // A treaty send can contain mixed per-recipient outcomes even in ordinary output.
    // After any sent response, the same reviewed set must not be directly resent.
    await directory.getByRole('button',{name:'Actions for selected alliances',exact:true}).click();
    await groupPicker.getByRole('option',{name:/Offer treaty/}).click();
    const offerEditor = page.getByRole('dialog',{name:'Offer treaty · 2 selected',exact:true});
    await visible(offerEditor);
    await offerEditor.getByRole('combobox',{name:'Acting alliance',exact:true}).selectOption('AA:91001');
    const treatyType = offerEditor.locator('[data-arg-name="type"]').getByRole('combobox');
    await treatyType.fill('MDP');
    await treatyType.press('Enter');
    await offerEditor.locator('[data-arg-name="days"] input').fill('3');
    await offerEditor.getByRole('button',{name:'Review',exact:true}).click();
    assert.deepEqual(await commandRequest('alliance treaty send',()=>offerEditor.getByRole('button',{name:'Offer treaty',exact:true}).click()),{receivers:'AA:91002,AA:91100',actingAlliance:'AA:91001',type:'MDP',days:'3'});
    await visible(offerEditor.getByText(/Sent:/));
    await visible(offerEditor.getByText('Reopen the action to send another offer.',{exact:true}));
    assert.equal(await offerEditor.getByRole('button',{name:'Review',exact:true}).isDisabled(),true);
    await shot('adapter-alliance-treaty-offered');
    await offerEditor.getByRole('button',{name:'Close',exact:true}).click();
    await offerEditor.waitFor({state:'hidden'});
    assert.equal(await searchAlliance.inputValue(),'Amber League');
    console.log('PASS treaty offer result prevents resending the reviewed set; return preserves selection');
    // Restore the previous member scenario for the general runner checks below.
    await page.goto(origin + '/__lab');
    await page.getByRole('button',{name:/Mira/}).click();
    await page.waitForURL('**/#/home');
    // Home has its own command-browser entry; the compact launcher lives on activity routes.
    await page.locator('main').getByRole('link',{name:/^Alliances/}).click();
    // Discover the real /who command by task, then exercise a literal with
    // both the qualified nation selector and an optional flag, without executing on paste.
    await page.getByRole('button',{name:'Open command launcher',exact:true}).first().click();
    const browserDialog = page.getByRole('dialog',{name:'Commands',exact:true});
    const intentSearch = browserDialog.getByRole('combobox',{name:'Command launcher search'});
    await intentSearch.fill('inspect a nation');
    const whoOption = browserDialog.getByRole('option',{name:/\/who\b/i});
    await visible(whoOption);
    await shot('06b-command-intent');
    await whoOption.click();
    const whoEditor = page.getByRole('dialog',{name:'/who',exact:true});
    await visible(whoEditor);
    await whoEditor.getByRole('button',{name:'Close',exact:true}).click();
    await whoEditor.waitFor({state:'hidden'});
    let pastesSent = 0;
    const checkPaste = request => { if (new URL(request.url()).pathname === '/sse/who') pastesSent++; };
    page.on('request',checkPaste);
    // Dispatch the app's actual paste handler without changing the Windows clipboard.
    await page.evaluate(() => {
        const data = new DataTransfer();
        data.setData('text/plain','/who nationOrAlliances:nation:92003 list:True');
        document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    });
    await visible(whoEditor);
    await visible(whoEditor.getByRole('radiogroup',{name:'list',exact:true}).getByRole('radio',{name:'True',exact:true}));
    assert.equal(pastesSent,0,'pasting must only prepare a draft');
    page.off('request',checkPaste);
    // Full page expansion is an ordinary continuation of the same drafted command.
    await whoEditor.getByRole('button',{name:'Open /who page',exact:true}).click();
    await page.waitForURL('**/#/command/who');
    const listFlag = page.getByRole('radiogroup',{name:'list',exact:true});
    const trueFlag = listFlag.getByRole('radio',{name:'True',exact:true});
    await visible(trueFlag);
    assert.equal(await trueFlag.getAttribute('aria-checked'),'true');
    await chooseOption('arg:listAlliances');
    await visible(page.getByRole('radiogroup',{name:'listAlliances',exact:true}));
    await chooseOption('hide');
    await page.getByRole('radiogroup',{name:'listAlliances',exact:true}).waitFor({state:'hidden'});
    await chooseOption('all');
    await visible(page.getByRole('radiogroup',{name:'listAlliances',exact:true}));
    await chooseOption('hide');
    assert.equal(await trueFlag.getAttribute('aria-checked'),'true');
    await shot('06c-who-ready');
    const runWho = page.getByRole('button',{name:/^Run \(/});
    assert.deepEqual(await commandRequest('who', () => runWho.click()), {nationOrAlliances:'nation:92003',list:'True'});
    await visible(page.locator('.embedTitle').getByText('Meridian Vale',{exact:true}));
    await visible(page.locator('.embedTitle').getByText(/Meridian Vale\(1\/1\)/));
    await shot('06d-who-list');
    const falseFlag = listFlag.getByRole('radio',{name:'False',exact:true});
    await falseFlag.click();
    assert.deepEqual(await commandRequest('who', () => runWho.click()), {nationOrAlliances:'nation:92003',list:'False'});
    await visible(page.locator('.embedTitle').getByText('Meridian Vale',{exact:true}));
    assert.equal(await page.locator('.embedTitle').getByText(/Meridian Vale\(1\/1\)/).count(),0);
    await listFlag.getByRole('radio',{name:'Default',exact:true}).click();
    assert.deepEqual(await commandRequest('who', () => runWho.click()), {nationOrAlliances:'nation:92003'});
    await visible(page.locator('.embedTitle').getByText('Meridian Vale',{exact:true}));
    console.log('PASS intent launcher, literal preparation, expansion and optional disclosure; True/False/default omission actual wire values');
    // Breadth: use the same literal command lookup and editor, not a calculator page.
    await page.getByRole('button',{name:'Open command launcher',exact:true}).first().click();
    await intentSearch.fill('/infra cost');
    const infraOption = browserDialog.getByRole('option',{name:/\/infra cost\b/i});
    await visible(infraOption);
    await infraOption.click();
    const infraDialog = page.getByRole('dialog',{name:'/infra cost',exact:true});
    await visible(infraDialog);
    await infraDialog.getByRole('button',{name:'Open /infra cost page',exact:true}).click();
    await page.waitForURL(url=>decodeURIComponent(url.hash)==='#/command/infra cost');
    await field('currentInfra').fill('1000');
    await field('maxInfra').fill('1200');
    const help = page.getByRole('button',{name:'Help for Max Infra',exact:true});
    assert.equal(await help.getAttribute('aria-expanded'),'false');
    await help.click();
    assert.equal(await help.getAttribute('aria-expanded'),'true');
    await visible(page.locator('[data-arg-name="maxInfra"]').getByText('maxInfra',{exact:true}));
    await shot('adapter-infra-local-help-desktop');
    await help.click();
    assert.equal(await help.getAttribute('aria-expanded'),'false');
    await shot('adapter-infra-ready-desktop');
    // Check syntax reveal/copy without touching the host operating system clipboard.
    const syntax = page.getByText('Syntax & shortcuts',{exact:true}).and(page.locator(':visible'));
    await syntax.click();
    const copy = page.getByRole('button',{name:'Copy command',exact:true});
    await visible(copy);
    const syntaxText = await page.locator('details[open]:visible p').filter({hasText:'/infra cost'}).textContent();
    assert.match(syntaxText,/\/infra cost.*currentInfra:1000.*maxInfra:1200/);
    await page.evaluate(() => {
        window.labCopyText = null;
        Object.defineProperty(navigator.clipboard, 'writeText', { configurable:true, value:async text => {window.labCopyText=text;} });
    });
    try {
        await copy.click();
        await page.waitForFunction(() => window.labCopyText !== null);
        assert.equal(await page.evaluate(()=>window.labCopyText),syntaxText);
    } finally {
        await page.evaluate(()=>{delete navigator.clipboard.writeText; delete window.labCopyText;});
    }
    await syntax.click();
    await copy.waitFor({state:'hidden'});
    const runInfra = page.getByRole('button',{name:/^Run \(/});
    assert.deepEqual(await commandRequest('infra cost',()=>runInfra.click()),{currentInfra:'1000',maxInfra:'1200'});
    await visible(page.getByText('$1,286,219',{exact:true}));
    await field('maxInfra').fill('20001');
    await visible(page.getByRole('heading',{name:'Previous result',exact:true}));
    await visible(page.getByText('$1,286,219',{exact:true}));
    assert.deepEqual(await commandRequest('infra cost',()=>runInfra.click()),{currentInfra:'1000',maxInfra:'20001'});
    await visible(page.getByText(/Infra cannot exceed/));
    await field('maxInfra').fill('1200');
    await page.setViewportSize({width:390,height:844});
    await chooseOption('arg:cities');
    await field('cities').fill('3');
    await chooseOption('arg:urbanization');
    await tap(page.getByRole('radiogroup',{name:'urbanization',exact:true}).getByRole('radio',{name:'True',exact:true}));
    await chooseOption('all');
    await chooseOption('hide');
    await visible(field('cities'));
    const policyFlag = page.getByRole('radiogroup',{name:'urbanization',exact:true}).getByRole('radio',{name:'True',exact:true});
    assert.equal(await policyFlag.getAttribute('aria-checked'),'true','explicit True must stay visibly selected after disclosure changes');
    await policyFlag.and(page.locator('[aria-checked="true"]')).waitFor({state:'visible'});
    await page.getByRole('radiogroup',{name:'urbanization',exact:true}).evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
    await visible(page.getByRole('heading',{name:'Previous result',exact:true}));
    await shot('adapter-infra-options-phone');
    assert.deepEqual(await commandRequest('infra cost',()=>tap(runInfra)),{currentInfra:'1000',maxInfra:'1200',cities:'3',urbanization:'True'});
    await visible(page.getByText('$3,665,724.15',{exact:true}));
    await visible(page.getByRole('heading',{name:'Result',exact:true}));
    await visible(page.getByRole('button',{name:'Clear result',exact:true}));
    await shot('adapter-infra-result-phone');
    await tap(page.getByRole('button',{name:'Clear result',exact:true}));
    await page.getByRole('heading',{name:'Result',exact:true}).waitFor({state:'hidden'});
    assert.equal(await field('cities').inputValue(),'3');
    await page.setViewportSize({width:1440,height:900});
    console.log('PASS literal /infra cost through the generic editor with omitted defaults and explicit policy/city options');
    // Real command page shares the executor with the launcher, uses the actual SSE parser.
    await go('/command/me');
    assert.equal(await page.getByText('snapshotDate',{exact:true}).count(),0);
    await shot('07-command-ready');
    await page.setViewportSize({width:390,height:844});
    await shot('07-command-ready-phone');
    // /me has one optional date; a direct control is preferable to an extra menu.
    const dateOption = page.getByRole('button',{name:'Snapshot Date',exact:true});
    await tap(dateOption);
    await visible(page.locator('[data-arg-name="snapshotDate"]'));
    await chooseOption('hide');
    await page.locator('[data-arg-name="snapshotDate"]').waitFor({state:'hidden'});
    await page.setViewportSize({width:1440,height:900});
    assert.deepEqual(await commandRequest('me', () => page.getByRole('button', { name: /^Run \(/ }).click()), {});
    await visible(page.locator('.embedTitle').getByText('Alder Reach', { exact: true }));
    await visible(page.getByText('Attack Range', { exact: true }).and(page.locator(':visible')));
    await visible(page.getByRole('button',{name:'Audit',exact:true}));
    await shot('07-command-result');
    await page.setViewportSize({width:390,height:844});
    await shot('07-command-result-phone');
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:'Alliance',exact:true}).click();
    await visible(page.locator('.embedTitle').getByText('Copper Coast',{exact:true}));
    await shot('07b-alliance-result');
    const cmd = await context.request.get(`${origin}/sse/who?nationOrAlliances=92003&list=true`);
    const bytes = await cmd.body();
    const frames=[];
    for (let i=0;i<bytes.length;) {
        const size=bytes.readUInt32BE(i); assert.ok(size>0 && i+4+size<=bytes.length);
        frames.push(unpack(bytes.subarray(i+4,i+4+size))); i+=4+size;
    }
    assert.equal(frames.length,2);
    assert.equal(frames[0].embeds[0].title,'Meridian Vale');
    assert.match(frames[0].embeds[0].description,/Now\/Remaining Buy\/Cap/);
    assert.match(frames[1].embeds[0].description,/Meridian Vale/);
    assert.ok(frames[0].buttons.some(b=>b.label==='Alliance'));
    assert.ok(!frames[0].buttons.some(b=>b.label==='Audit'));
    console.log('PASS real /me, contextual Alliance follow-on and two-frame /who listing');

}
