import assert from 'node:assert/strict';

const auditCommandRequest = request => {
    const path = decodeURIComponent(new URL(request.url()).pathname);
    return path.startsWith('/sse/') && path.slice('/sse/'.length).replaceAll('/',' ').toLowerCase() === 'audit run';
};
const isReportRequest = request => new URL(request.url()).pathname === '/api/audit_report';

async function chooseAudit(report, page, visible, name) {
    const checks = report.getByRole('group',{name:'Checks',exact:true}).getByRole('combobox');
    await visible(checks);
    await checks.fill(name);
    const option = page.getByRole('option').filter({hasText:new RegExp('^'+name+'\\b','i')});
    await visible(option);
    await option.click();
}

async function checkSelectedNativeAudit({page,visible,shot,cdp}) {
    // Audit the exact checked set, including Alder Reach hidden by the roster filter.
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    assert.equal(await page.evaluate(() => matchMedia('(pointer: fine)').matches),true);
    const sends = [], reportReads = [];
    const recordRequest = request => {
        if (auditCommandRequest(request)) sends.push(request);
        if (isReportRequest(request)) reportReads.push(request);
    };
    page.on('request',recordRequest);
    await page.getByRole('button',{name:'Audit selected',exact:true}).click();
    const report = page.getByRole('dialog',{name:'Audit 2 selected nations',exact:true});
    const review = report.getByRole('button',{name:'Notify selected',exact:true});
    const unavailable = async () => !(await review.isVisible()) || await review.isDisabled();
    assert.ok(await unavailable());
    await chooseAudit(report,page,visible,'Buy spies');
    await chooseAudit(report,page,visible,'Inactivity');
    await report.getByRole('heading',{name:'Audit 2 selected nations',exact:true}).click();
    const [request] = await Promise.all([
        page.waitForRequest(isReportRequest),
        report.getByRole('button',{name:'Run audit',exact:true}).click(),
    ]);
    const reportArgs = new URLSearchParams(request.postData());
    assert.equal(reportArgs.get('nations'),'nation:92001,nation:92002');
    assert.deepEqual(new Set(reportArgs.get('includeAudits').split(',')),new Set(['BUY_SPIES','INACTIVE']));
    const scenario = process.env.LAB_AUDIT_SCENARIO;
    if (scenario === 'legacy' || scenario === 'invalid') {
        await visible(report.getByRole('alert'));
        assert.ok(await unavailable());
        assert.equal(sends.length,0);
        await shot('roster-audit-'+scenario);
        await report.getByRole('button',{name:'Close',exact:true}).click();
        await report.waitFor({state:'hidden'});
        page.off('request',recordRequest);
        await visible(page.getByText(/2 selected.*1 hidden/));
        console.log('PASS '+scenario+' report cannot authorize audit delivery');
        return;
    }
    await visible(report.getByText('No findings reported',{exact:true}));
    await visible(report.getByText('20 spies',{exact:true}));
    await visible(report.getByText('Alder Reach',{exact:true}));
    await visible(report.getByText('Northglass',{exact:true}));
    await report.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
    await shot('roster-native-audit');
    assert.equal(sends.length,0);
    const filter = report.getByLabel('Audit results view',{exact:true});
    await filter.selectOption('BUY_SPIES');
    await visible(report.getByText('20 spies',{exact:true}));
    await report.getByText('Northglass',{exact:true}).waitFor({state:'hidden'});
    assert.ok(await unavailable());
    const recipient = report.getByRole('checkbox',{name:/^(Select )?Alder Reach$/});
    await recipient.check();
    assert.equal(sends.length,0);
    // On a narrow real touch viewport, the same finding retains full technical detail and P&W handoff.
    await page.setViewportSize({width:390,height:844});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches),true);
    await report.getByRole('button',{name:'Show details for 92001',exact:true}).tap();
    await visible(report.getByText(/You have 20 spies.*purchase max spies every day/).last());
    await visible(report.getByRole('link',{name:'Open nation in P&W',exact:true}));
    await visible(report.getByRole('link',{name:'Open existing interview',exact:true}));
    await shot('roster-native-audit-narrow');
    if (scenario === 'denied') {
        assert.ok(await unavailable());
        assert.equal(sends.length,0);
        console.log('PASS denied audit delivery permission, preserved read result and details');
    } else {
        await visible(review);
        await review.tap();
        await visible(page.getByRole('button',{name:'Send reminders',exact:true}));
        const submit = page.getByRole('button',{name:'Send reminders',exact:true});
        assert.equal(sends.length,0);
        await page.getByRole('checkbox',{name:'Include Discord mentions',exact:true}).check();
        await visible(page.getByRole('button',{name:'Show mentions',exact:true}));
        // Clipboard permission only for this isolated loopback browser.
        await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(page.url()).origin});
        await page.getByRole('button',{name:'Copy Discord ping command',exact:true}).tap();
        await visible(page.getByRole('status').filter({hasText:'Copied'}));
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()),'/audit run nationList:nation:92001 audits:BUY_SPIES pingUser:True');
        assert.equal(sends.length,0);
        await page.getByRole('checkbox',{name:'In-game mail',exact:true}).check();
        await page.getByRole('checkbox',{name:/^Post in interview channels/}).check();
        await visible(submit);
        assert.equal(sends.length,0);
        await shot('roster-audit-review-narrow');
        const [delivery] = await Promise.all([page.waitForRequest(auditCommandRequest),submit.tap()]);
        const args = new URL(delivery.url()).searchParams;
        assert.equal(args.get('nationList'),'nation:92001');
        assert.equal(args.get('audits'),'BUY_SPIES');
        for (const key of ['mailResults','postInInterviewChannels','pingUser']) assert.equal(args.get(key)?.toLowerCase(),'true');
        await visible(page.getByText(/Alder Reach\/92001: SUCCESS/i).last());
        await visible(page.getByText(/Posted to/i).last());
        assert.equal(sends.length,1);
        assert.equal(reportReads.length,1);
        await shot('roster-audit-delivery-result');
        await report.getByRole('button',{name:'Back to findings',exact:true}).click();
        // Editing future checks leaves the previous result, not a new result or a delivery.
        await report.getByRole('button',{name:/Edit checks/}).click();
        await chooseAudit(report,page,visible,'Required MMR');
        await report.getByRole('heading',{name:'Audit 2 selected nations',exact:true}).click();
        await visible(report.getByText('Previous audit result',{exact:true}));
        assert.equal(reportReads.length,1);
        assert.equal(sends.length,1);
        const [rerun] = await Promise.all([
            page.waitForRequest(isReportRequest),
            report.getByRole('button',{name:'Rerun audit',exact:true}).click(),
        ]);
        const rerunArgs = new URLSearchParams(rerun.postData());
        assert.equal(rerunArgs.get('nations'),'nation:92001,nation:92002');
        assert.deepEqual(new Set(rerunArgs.get('includeAudits').split(',')),new Set(['BUY_SPIES','INACTIVE','INCORRECT_MMR']));
        await filter.getByRole('option',{name:'Required MMR (2)',exact:true}).waitFor({state:'attached'});
        await filter.selectOption('INCORRECT_MMR');
        await visible(report.getByText('5050',{exact:true}));
        await visible(report.getByText('Northglass',{exact:true}));
        await report.getByRole('checkbox',{name:/^(Select )?Northglass$/}).check();
        await filter.selectOption('BUY_SPIES');
        await visible(report.getByRole('checkbox',{name:/^(Select )?Alder Reach$/}));
        assert.equal(await report.getByRole('checkbox',{name:/^(Select )?Alder Reach$/}).isChecked(),false);
        assert.ok(await unavailable());
        assert.equal(sends.length,1);
        assert.equal(reportReads.length,2);
        console.log('PASS exact selected finding, reviewed send, returned result, and explicit rerun with check-specific recipient reset');
    }
    await report.getByRole('button',{name:'Close',exact:true}).click();
    await report.waitFor({state:'hidden'});
    await page.setViewportSize({width:1440,height:900});
    await visible(page.getByText(/2 selected.*1 hidden/));
    page.off('request',recordRequest);
}

async function checkPublicRosterBoundary({page,visible,checkbox}) {
    // An inspected population remains public even under the officer's session.
    await visible(checkbox('Greypoint'));
    assert.equal(await page.getByRole('button',{name:'Audit selected',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Actions for selected nations',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Actions for Greypoint',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Inspect Greypoint',exact:true}).count(),0);
    assert.equal(await checkbox('Greypoint').isChecked(),true);
    await visible(page.getByText('Copper Coast | Alliance',{exact:true}));
}

/** Normal-entry isolated audit walkthrough, without the unrelated full-roster mutations. */
export async function checkAudit({page,visible,shot}) {
    const checkbox = name => page.getByRole('checkbox',{name:'Select '+name,exact:true});
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    const rosterLink = page.getByRole('link',{name:'Members & applicants',exact:true}).first();
    if (!await rosterLink.isVisible()) await page.getByRole('button',{name:'Internal Affairs',exact:true}).click();
    await rosterLink.click();
    await visible(page.getByRole('heading',{name:'Members & applicants',exact:true}));
    await visible(checkbox('Alder Reach'));
    if (process.env.LAB_AUDIT_SCENARIO === 'scale') {
        const selectAll = page.getByRole('button',{name:/^Select 36 matching$/});
        const headerSelect = page.getByRole('checkbox',{name:/Select.*matching/i});
        if (await selectAll.isVisible()) await selectAll.click();
        else await headerSelect.check();
        await page.getByRole('button',{name:'Audit selected',exact:true}).click();
        const report = page.getByRole('dialog',{name:'Audit 36 selected nations',exact:true});
        for (const check of ['Buy spies','Inactivity','Required MMR','Finish objectives','Alliance color','Buy land','Unpowered cities','Check deposits','Negative revenue']) await chooseAudit(report,page,visible,check);
        await report.getByRole('heading',{name:'Audit 36 selected nations',exact:true}).click();
        await report.getByRole('button',{name:'Run audit',exact:true}).click();
        const view = report.getByLabel('Audit results view',{exact:true});
        await visible(view);
        await visible(report.getByRole('columnheader',{name:/Required MMR/}));
        await visible(report.getByRole('columnheader',{name:/Finish objectives/}));
        await shot('audit-scale-comparison');
        await report.getByRole('button',{name:'Show details for 92511',exact:true}).click();
        await visible(report.getByText(/^Blocks Buy spies, Required MMR/));
        await shot('audit-scale-prerequisite');
        await report.getByRole('button',{name:'Hide details for 92511',exact:true}).click();
        await view.selectOption('__all');
        await visible(report.getByRole('columnheader',{name:/Check deposits/}));
        await shot('audit-scale-all-checks');
        await view.selectOption('BUY_SPIES');
        await visible(report.getByText('20 spies',{exact:true}).first());
        await report.getByRole('button',{name:/^Select all \d+$/}).click();
        await report.getByRole('button',{name:'Notify selected',exact:true}).click();
        await visible(report.getByRole('region',{name:'Review reminders'}));
        await shot('audit-scale-reminders');
        await report.getByRole('button',{name:'Cancel',exact:true}).click();
        await view.selectOption('');
        await page.setViewportSize({width:390,height:844});
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
        await visible(report.getByRole('columnheader',{name:/Nation/}));
        await shot('audit-scale-narrow');
        await report.getByRole('columnheader',{name:/Required MMR/}).scrollIntoViewIfNeeded();
        await shot('audit-scale-narrow-mmr');
        await report.getByRole('button',{name:'Close',exact:true}).click();
        console.log('PASS scale: exact 36 selected, evidence and all-check comparison, affected review and narrow return without delivery');
        return;
    }
    await checkbox('Alder Reach').check();
    await checkbox('Northglass').check();
    await page.getByLabel('Search roster',{exact:true}).fill('Northglass');
    await visible(page.getByText(/2 selected.*1 hidden/));
    await checkSelectedNativeAudit({page,visible,shot,cdp});
    assert.equal(await checkbox('Northglass').isChecked(),true);
    await page.getByLabel('Search roster',{exact:true}).fill('Alder Reach');
    assert.equal(await checkbox('Alder Reach').isChecked(),true);
    await page.getByRole('button',{name:'Clear',exact:true}).click();
    if (process.env.LAB_AUDIT_SCENARIO) return;
    // A single selected check should remain a simple report on a phone.
    await checkbox('Alder Reach').check();
    await page.setViewportSize({width:390,height:844});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await page.getByRole('button',{name:'Audit selected',exact:true}).click();
    const singleReport = page.getByRole('dialog',{name:'Audit 1 selected nation',exact:true});
    await chooseAudit(singleReport,page,visible,'Required MMR');
    await singleReport.getByRole('heading',{name:'Audit 1 selected nation',exact:true}).click();
    await singleReport.getByRole('button',{name:'Run audit',exact:true}).click();
    await visible(singleReport.getByText('5050',{exact:true}));
    assert.equal(await singleReport.getByRole('columnheader',{name:/Required MMR/}).count(),1);
    assert.equal(await singleReport.getByRole('columnheader',{name:'Status',exact:true}).count(),0);
    assert.ok(await singleReport.getByRole('button',{name:'Notify selected',exact:true}).isDisabled());
    await singleReport.getByRole('checkbox',{name:'Select Alder Reach',exact:true}).check();
    assert.ok(await singleReport.getByRole('button',{name:'Notify selected',exact:true}).isEnabled());
    await singleReport.getByRole('button',{name:'Show details for 92001',exact:true}).click();
    await visible(singleReport.getByText(/mmr=5050/).last());
    await visible(singleReport.getByRole('button',{name:'View builds',exact:true}));
    await shot('audit-single-mmr-narrow');
    await singleReport.getByRole('button',{name:'Close',exact:true}).click();
    await visible(checkbox('Alder Reach'));
    assert.ok(await checkbox('Alder Reach').isChecked());
    await page.getByRole('button',{name:'Clear',exact:true}).click();
    await page.setViewportSize({width:1440,height:900});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    // Different explicitly inspected alliance must not redirect guild scope or become a pass.
    await page.goto(new URL('/#/nations/'+encodeURIComponent('nation:92005'),page.url()).href);
    await visible(checkbox('Greypoint'));
    await checkbox('Greypoint').check();
    await checkPublicRosterBoundary({page,visible,checkbox});
    console.log('PASS isolated normal-entry selected audit, check-specific result, hidden selection and external exclusion');
}

export async function checkRoster({ page, visible, shot }) {
    const nation = name => page.getByRole('link', { name: 'Open ' + name + ' in Politics & War', exact: true });
    const checkbox = name => page.getByRole('checkbox', { name: 'Select ' + name, exact: true });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", {enabled:false});
    assert.equal(await page.evaluate(() => matchMedia("(pointer: fine)").matches), true);
    const addMeasure = async (command) => {
        await page.getByRole('button',{name:'+ Column',exact:true}).click();
        const picker = page.getByRole('dialog',{name:'Choose DBNation placeholder',exact:true});
        await visible(picker);
        await picker.getByPlaceholder('Search placeholder path, description, or arg name').fill(command);
        await picker.getByRole('option').filter({hasText:command}).first().click();
    };
    const members = page.getByRole('heading', { name: 'Members & applicants', exact: true });
    // Normal app navigation, using the signed-in synthetic officer.
    const rosterLink = page.getByRole('link', { name:'Members & applicants', exact:true }).first();
    if (!await rosterLink.isVisible()) await page.getByRole('button', { name:'Internal Affairs', exact:true }).click();
    await rosterLink.click();
    await visible(members);
    await visible(nation('Alder Reach'));
    await visible(nation('Low Lantern'));
    await shot('roster-desktop');
    await page.setViewportSize({width:1024,height:800});
    await shot('roster-medium');
    await page.setViewportSize({width:1440,height:900});

    await page.getByRole('button', { name: /^Applicants 2/ }).click();
    await page.getByLabel('Activity', { exact: true }).selectOption('active');
    await visible(nation('Fern Crossing'));
    await nation('Cairn Bay').waitFor({ state:'hidden' });
    await visible(page.getByRole('button', {name:'Select 1 matching', exact:true}));
    await checkbox('Fern Crossing').check();
    await addMeasure('getaircraft');
    await visible(page.getByRole('columnheader',{name:/aircraft/i}));
    assert.equal(await checkbox('Fern Crossing').isChecked(),true);
    await page.getByRole('button', { name: /^Members\b/ }).click();
    await page.getByLabel('Activity', { exact: true }).selectOption('inactive');
    await visible(nation('Low Lantern'));
    await nation('Fern Crossing').waitFor({ state:'hidden' });
    await visible(page.getByText(/1 selected.*1 hidden/));
    // Inspect an unselected subject without changing the checked group.
    const who = page.waitForRequest(r => new URL(r.url()).pathname.endsWith('/sse/who'));
    await page.getByRole('button', { name: 'Inspect Low Lantern', exact: true }).click();
    const request = await who;
    assert.equal(new URL(request.url()).searchParams.get('nationOrAlliances'), 'nation:92102');
    const inspect = page.getByRole('dialog', { name: 'Inspect Low Lantern' });
    await visible(inspect);
    await visible(inspect.getByText('Low Lantern', { exact: true }));
    await visible(inspect.getByText('Units:', { exact: false }).first());
    await shot('roster-inspect');
    await page.keyboard.press('Escape');
    await inspect.waitFor({ state: 'hidden' });
    assert.equal(await checkbox('Low Lantern').isChecked(), false);
    await visible(page.getByText(/1 selected.*1 hidden/));
    // The shared chooser searches the full compatible catalog, while a
    // concrete row's verified read binds that row, not the hidden selection.
    await page.getByRole('button', {name:'Actions for Low Lantern',exact:true}).click();
    const chooser = page.getByRole('dialog',{name:'Low Lantern · Actions',exact:true});
    const searchActions = chooser.getByRole('combobox',{name:'Search nation actions',exact:true});
    await visible(searchActions);
    await chooser.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
    await shot('roster-action-chooser');
    await searchActions.fill('war counter nation');
    await visible(chooser.getByRole('option').filter({hasText:'Find war counters'}).first());
    await searchActions.fill('/who');
    await searchActions.press('Enter');
    const commandEditor = page.getByRole('dialog',{name:'/who',exact:true});
    await visible(commandEditor);
    // The existing expression editor opens its suggestions on focus; click
    // the command heading to dismiss them before using the Run control.
    await commandEditor.getByRole('heading',{name:'/who',exact:true}).click();
    const [rowLookup] = await Promise.all([
        page.waitForRequest(r => new URL(r.url()).pathname.endsWith('/sse/who')),
        commandEditor.getByRole('button',{name:/^Run\b/}).click({timeout:10000}),
    ]);
    assert.equal(new URL(rowLookup.url()).searchParams.get('nationOrAlliances'),'nation:92102');
    await visible(commandEditor.getByText('Low Lantern',{exact:true}).last());
    await shot('roster-context-row-result');
    await commandEditor.getByRole('button',{name:'Close',exact:true}).click();
    await commandEditor.waitFor({state:'hidden'});
    await visible(page.getByText(/1 selected.*1 hidden/));
    assert.equal(await checkbox('Low Lantern').isChecked(), false);
    await checkbox('Low Lantern').check();
    await visible(page.getByText(/2 selected/));
    // Group lookup is one command with the exact explicitly checked IDs;
    // use a genuine remaining /who option rather than just proving a button.
    await page.getByRole('button',{name:'Look up selected',exact:true}).click();
    await visible(commandEditor);
    // The existing expression editor opens its suggestions on focus; click
    // the command heading to dismiss them before using the Run control.
    await commandEditor.getByRole('heading',{name:'/who',exact:true}).click();
    const optionPicker = commandEditor.getByRole('combobox',{name:'Optional arguments',exact:true});
    const listFlag = commandEditor.getByRole('radiogroup',{name:'list',exact:true});
    if (!await listFlag.isVisible()) await optionPicker.selectOption('arg:list');
    await listFlag.getByRole('radio',{name:'True',exact:true}).click();
    const [groupLookup] = await Promise.all([
        page.waitForRequest(r => new URL(r.url()).pathname.endsWith('/sse/who')),
        commandEditor.getByRole('button',{name:/^Run\b/}).click({timeout:10000}),
    ]);
    const groupArgs = new URL(groupLookup.url()).searchParams;
    assert.equal(groupArgs.get('nationOrAlliances'),'nation:92101,nation:92102');
    assert.equal(groupArgs.get('list'),'True');
    await visible(commandEditor.getByText('(2 nations) AA: Copper Coast',{exact:true}));
    await visible(commandEditor.getByRole('link',{name:'Fern Crossing',exact:true}));
    await visible(commandEditor.getByRole('link',{name:'Low Lantern',exact:true}));
    await shot('roster-context-set-result');
    await commandEditor.getByRole('button',{name:'Close',exact:true}).click();
    await commandEditor.waitFor({state:'hidden'});
    await visible(page.getByText(/2 selected.*1 hidden/));
    await page.getByRole('button', { name: 'Review selection', exact:true }).click();
    await visible(nation('Fern Crossing'));
    await visible(nation('Low Lantern'));
    assert.equal(await checkbox('Fern Crossing').isChecked(), true);
    assert.equal(await checkbox('Low Lantern').isChecked(), true);
    assert.equal(await nation('Fern Crossing').getAttribute('href'), 'https://politicsandwar.com/nation/id=92101');
    assert.equal(await page.getByRole('link',{name:'Selected table',exact:true}).count(),0);
    await shot('roster-selection');
    await page.getByRole('button', { name:'Back to roster', exact:true }).click();
    await visible(nation('Low Lantern'));
    await visible(page.getByText(/2 selected.*1 hidden/));
    await page.getByRole('button', { name:'Review selection', exact:true }).click();
    await visible(nation('Fern Crossing'));
    await page.setViewportSize({ width:390, height:844 });
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    await visible(checkbox('Low Lantern'));
    await shot('roster-narrow');
    const comparison = page.getByRole('table').first();
    assert.equal(await comparison.getByRole('columnheader',{name:'More',exact:true}).count(),0);
    const geometry = await comparison.evaluate(table => {
        const host = table.parentElement.getBoundingClientRect();
        const columns = [...table.tHead.rows[0].cells].slice(1,4);
        return { width: host.width, columns: columns.map(cell => ({ title: cell.innerText, width: cell.getBoundingClientRect().width, visible: cell.getBoundingClientRect().right <= host.right + 1 })) };
    });
    console.log('General roster phone geometry:', JSON.stringify(geometry));
    assert.ok(geometry.columns.every(column => column.visible), 'Nation, position and last activity fit together');
    const scrolled = await comparison.evaluate(el => {
        const host=el.parentElement; host.scrollLeft=host.scrollWidth-host.clientWidth;
        const rect=host.getBoundingClientRect(); return {left:rect.left,right:rect.right,offset:host.scrollLeft};
    });
    assert.ok(scrolled.offset>0);
    const identity = await page.getByRole('button',{name:'Inspect Low Lantern',exact:true}).boundingBox();
    assert.ok(identity && identity.x>=scrolled.left && identity.x+identity.width<=scrolled.right);
    assert.ok((await checkbox('Low Lantern').boundingBox()).x>=scrolled.left);
    await shot('roster-narrow-scrolled');
    await comparison.evaluate(el => el.parentElement.scrollLeft=0);
    await page.getByRole('button',{name:'Actions for Fern Crossing',exact:true}).tap();
    const narrowActions = page.getByRole('dialog',{name:'Fern Crossing · Actions',exact:true});
    await visible(narrowActions.getByRole('combobox',{name:'Search nation actions',exact:true}));
    await narrowActions.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
    await shot('roster-context-narrow');
    await narrowActions.getByRole('button',{name:'Close',exact:true}).tap();
    await narrowActions.waitFor({state:'hidden'});
    assert.equal(await checkbox('Low Lantern').isChecked(), true);
    await page.getByRole('button', { name:'Inspect Fern Crossing', exact:true }).tap();
    const narrowInspect = page.getByRole('dialog', { name:'Inspect Fern Crossing' });
    await visible(narrowInspect.getByText('Fern Crossing', { exact:true }));
    await shot('roster-inspect-narrow');
    await narrowInspect.getByRole('button', { name:'Close', exact:true }).tap();
    await narrowInspect.waitFor({ state:'hidden' });
    assert.equal(await checkbox('Low Lantern').isChecked(), true);
    assert.equal(await checkbox('Fern Crossing').isChecked(), true);
    await page.getByRole('button', { name:'Clear', exact:true }).tap();
    await page.getByText(/2 selected/).waitFor({ state:'hidden' });
    await page.setViewportSize({ width:1440, height:900 });


    // Staff workflow: select two members, then hide the overdue one by search.
    await page.getByLabel('Activity',{exact:true}).selectOption('all');
    await visible(checkbox('Alder Reach'));
    await checkbox('Alder Reach').check();
    await checkbox('Northglass').check();
    await page.getByLabel('Search roster',{exact:true}).fill('Northglass');
    await visible(page.getByText(/2 selected.*1 hidden/));
    await page.getByRole('button',{name:'Actions for selected nations',exact:true}).click();
    const selectedChooser = page.getByRole('dialog',{name:'2 selected · Actions',exact:true});
    const groupSearch = selectedChooser.getByRole('combobox',{name:'Search selected actions',exact:true});
    await visible(groupSearch);
    await selectedChooser.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
    await shot('roster-selected-actions');
    await groupSearch.fill('spy');
    await visible(selectedChooser.getByRole('option').filter({hasText:'Overdue spy purchases'}));
    await groupSearch.press('Enter');
    const auditEditor = page.getByRole('dialog',{name:'/audit hasnotboughtspies',exact:true});
    await visible(auditEditor);
    await auditEditor.getByRole('heading',{name:'/audit hasnotboughtspies',exact:true}).click();
    const auditRequest = r => {
        const path = decodeURIComponent(new URL(r.url()).pathname);
        return path.startsWith('/sse/') && path.slice('/sse/'.length).replaceAll('/',' ').toLowerCase() === 'audit hasnotboughtspies';
    };
    const [audit] = await Promise.all([
        page.waitForRequest(auditRequest),
        auditEditor.getByRole('button',{name:/^Run\b/}).click({timeout:10000}),
    ]);
    assert.equal(new URL(audit.url()).searchParams.get('nations'),'nation:92001,nation:92002');
    await visible(auditEditor.getByText('Nations lacking spies',{exact:true}));
    await visible(auditEditor.getByText(/Alder Reach: 20\/60/).last());
    await visible(auditEditor.getByText(/900000000000000201/).last());
    assert.equal(await auditEditor.getByText(/Northglass: 60\/60/).count(),0);
    await shot('roster-selected-audit-result');
    await auditEditor.getByRole('button',{name:'Close',exact:true}).click();
    await auditEditor.waitFor({state:'hidden'});
    await visible(page.getByText(/2 selected.*1 hidden/));
    // Staff grant from the exact checked set. The review issues a keyed bulk
    // transfer, never another force-enabled grant calculation.
    await cdp.send("Emulation.setTouchEmulationEnabled",{enabled:false});
    assert.equal(await page.evaluate(() => matchMedia("(pointer: fine)").matches),true);
    await page.getByRole('button',{name:'Actions for selected nations',exact:true}).click();
    await groupSearch.fill('grant city');
    await visible(selectedChooser.getByRole('option').filter({hasText:'Grant cities'}));
    await selectedChooser.getByRole('option').filter({hasText:'Grant cities'}).click();
    const grantEditor = page.getByRole('dialog',{name:/Grant cities/});
    await visible(grantEditor);
    await grantEditor.getByText('Recipients (2)',{exact:true}).click();
    await visible(grantEditor.getByText('Alder Reach',{exact:true}));
    await visible(grantEditor.getByText('Northglass',{exact:true}));
    await grantEditor.getByText('Recipients (2)',{exact:true}).click();
    assert.equal(await grantEditor.locator('[data-arg-name="receivers"],[data-arg-name="force"]').count(),0);
    const target = grantEditor.locator('[data-arg-name="amount"]').locator('input:visible').first();
    await target.fill('20');
    await grantEditor.locator('[data-arg-name="upTo"]').getByRole('radio',{name:'Target',exact:true}).click();
    await grantEditor.locator('[data-arg-name="use_receiver_tax_account"]').getByRole('radio',{name:'Yes',exact:true}).click();
    const grantRequest = path => request => decodeURIComponent(new URL(request.url()).pathname).replaceAll('/',' ').trim() === 'sse ' + path;
    await shot("roster-grant-draft-desktop");
    const [firstGrant] = await Promise.all([page.waitForRequest(grantRequest('grant city')), grantEditor.getByRole('button',{name:'Review grant',exact:true}).click()]);
    const grantArgs = new URL(firstGrant.url()).searchParams;
    assert.equal(grantArgs.get('receivers'),'nation:92001,nation:92002');
    assert.equal(grantArgs.get('amount'),'20');
    assert.equal(grantArgs.get('upTo')?.toLowerCase(),'true');
    assert.notEqual(grantArgs.get('force')?.toLowerCase(),'true');
    await visible(grantEditor.getByText("Transfer to 2 nations",{exact:true}));
    await visible(grantEditor.getByText("Money $1,000,000",{exact:true}));
    assert.equal(await grantEditor.getByRole("link",{name:"Review recipient amounts"}).getAttribute("href"),"https://docs.google.com/spreadsheets/d/fixture_checked_grant/edit#gid=12");
    await visible(grantEditor.getByRole("region",{name:"Reported transfer warnings"}).getByText("Northglass",{exact:true}));
    await shot('roster-grant-review-desktop');
    await target.fill('21');
    assert.ok(await grantEditor.getByRole('button',{name:'Confirm',exact:true}).isDisabled());
    const [secondGrant] = await Promise.all([page.waitForRequest(grantRequest('grant city')), grantEditor.getByRole('button',{name:'Run again',exact:true}).click()]);
    assert.equal(new URL(secondGrant.url()).searchParams.get('amount'),'21');
    await visible(grantEditor.getByText("Money $2,000,000",{exact:true}));
    await page.setViewportSize({width:390,height:844});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    await grantEditor.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
    await grantEditor.getByRole("button",{name:"Confirm",exact:true}).scrollIntoViewIfNeeded();
    await shot('roster-grant-review-touch');
    const [grantTransfer] = await Promise.all([page.waitForRequest(grantRequest('transfer bulk')),grantEditor.getByRole('button',{name:'Confirm',exact:true}).tap()]);
    const transferArgs = new URL(grantTransfer.url()).searchParams;
    assert.equal(transferArgs.get('key'),'54cd98c9-5920-4363-8837-3a9ff57aaf21');
    assert.equal(transferArgs.get('use_receiver_tax_account'),'true');
    const outcomes = grantEditor.getByRole("region",{name:"Reported transfer outcomes"});
    // The receipt now leads with named outcomes; the original raw response
    // is retained on demand, rather than a visible aggregate "Total sent".
    const sent = outcomes.getByRole("row").filter({has:page.getByText("Alder Reach",{exact:true})});
    const blocked = outcomes.getByRole("row").filter({has:page.getByText("Northglass",{exact:true})});
    await visible(sent.getByText("Sent",{exact:true}));
    await visible(blocked.getByText("Blockade",{exact:true}));
    await visible(grantEditor.getByText("Close and choose recipients before another grant.",{exact:true}));
    assert.equal(await grantEditor.getByRole("button",{name:"Review grant",exact:true}).isDisabled(),true);
    await outcomes.getByText("Blockade",{exact:true}).scrollIntoViewIfNeeded();
    await shot('roster-grant-result-touch');
    await grantEditor.getByRole('button',{name:'Close',exact:true}).tap();
    await grantEditor.waitFor({state:'hidden'});
    await page.setViewportSize({width:1440,height:900});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await visible(page.getByText(/2 selected.*1 hidden/));
    console.log('PASS checked one-off grant: hidden receiver, explicit city target and tax funding, stale review blocked, exact transfer bulk continuation, mixed outcome');
    if (process.env.LAB_GRANT_SET_ONLY === '1') return;
    // Exact selected write: both checked nations, including hidden Alder Reach.
    // Editing a reviewed mail draft invalidates the first confirmation.
    await page.getByRole('button',{name:'Actions for selected nations',exact:true}).click();
    const mailOption = selectedChooser.getByRole('option').filter({hasText:'Send in-game mail'});
    await visible(mailOption);
    assert.equal(await selectedChooser.getByRole('option').filter({hasText:'Change alliance position'}).count(), 0);
    await mailOption.click();
    const mailEditor = page.getByRole('dialog',{name:/Send in-game mail/});
    await visible(mailEditor);
    await mailEditor.getByText('Recipients (2)',{exact:true}).click();
    await visible(mailEditor.getByText('Alder Reach',{exact:true}));
    await visible(mailEditor.getByText('Northglass',{exact:true}));
    await mailEditor.getByText('Recipients (2)',{exact:true}).click();
    assert.equal(await mailEditor.locator('[data-arg-name="nations"]').count(), 0);
    assert.equal(await mailEditor.locator('[data-arg-name="apiKey"],[data-arg-name="force"]').count(), 0);
    const mailSubject = mailEditor.locator('[data-arg-name="subject"]').locator('input:visible,textarea:visible').first();
    await mailSubject.fill('Training reminder');
    const mailBody = mailEditor.locator('[data-arg-name="message"]');
    // Use the shared HTML editor's built-in Raw mode for deterministic text.
    await mailBody.getByRole('button',{name:'Raw',exact:true}).click();
    await mailBody.getByLabel('message raw HTML editor',{exact:true}).fill('<p>Review the exercise plan.</p>');
    const guildSender = mailEditor.locator('[data-arg-name="sendFromGuildAccount"]');
    if (!await guildSender.isVisible()) await mailEditor.getByLabel('Optional arguments').selectOption('arg:sendFromGuildAccount');
    await guildSender.getByRole('radio',{name:'True',exact:true}).click();
    const commandRequest = path => r => decodeURIComponent(new URL(r.url()).pathname).replaceAll('/',' ').trim() === 'sse ' + path;
    const [firstMail] = await Promise.all([page.waitForRequest(commandRequest('mail send')),mailEditor.getByRole('button',{name:'Review mail',exact:true}).click()]);
    const firstMailArgs = new URL(firstMail.url()).searchParams;
    assert.equal(firstMailArgs.get('nations'),'nation:92001,nation:92002');
    assert.equal(firstMailArgs.get('subject'),'Training reminder');
    assert.match(firstMailArgs.get('message'),/Review the exercise plan/);
    assert.equal(firstMailArgs.has('apiKey'),false);
    assert.notEqual(firstMailArgs.get('force')?.toLowerCase(),'true');
    assert.equal(firstMailArgs.get('sendFromGuildAccount')?.toLowerCase(),'true');
    await visible(mailEditor.getByText(/Send 2 messages to\s+nations/));
    await visible(mailEditor.getByRole('button',{name:'Confirm',exact:true}));
    await shot('roster-mail-review');
    await mailSubject.fill('Updated training reminder');
    await visible(mailEditor.getByText('Inputs changed. Run again.',{exact:true}));
    assert.equal(await mailEditor.getByRole('button',{name:'Confirm',exact:true}).isDisabled(),true);
    const [reviewMail] = await Promise.all([page.waitForRequest(commandRequest('mail send')),mailEditor.getByRole('button',{name:'Run again',exact:true}).click()]);
    assert.equal(new URL(reviewMail.url()).searchParams.get('subject'),'Updated training reminder');
    await visible(mailEditor.getByRole('button',{name:'Confirm',exact:true}));
    const [confirmedMail] = await Promise.all([page.waitForRequest(commandRequest('mail send')),mailEditor.getByRole('button',{name:'Confirm',exact:true}).click()]);
    const sentMailArgs = new URL(confirmedMail.url()).searchParams;
    assert.equal(sentMailArgs.get('nations'),'nation:92001,nation:92002');
    assert.equal(sentMailArgs.get('subject'),'Updated training reminder');
    assert.equal(sentMailArgs.get('force')?.toLowerCase(),'true');
    assert.equal(sentMailArgs.has('apiKey'),false);
    assert.equal(sentMailArgs.get('sendFromGuildAccount')?.toLowerCase(),'true');
    await visible(mailEditor.getByText(/Done sending mail:/).last());
    await visible(mailEditor.getByText(/Error sending mail to Northglass \(92002\)/).last());
    await shot('roster-mail-mixed-outcome');
    await mailEditor.getByRole('button',{name:'Close',exact:true}).click();
    await mailEditor.waitFor({state:'hidden'});
    await visible(page.getByText(/2 selected.*1 hidden/));
    assert.equal(await checkbox('Northglass').isChecked(),true);
    console.log('PASS exact checked-nation mail: hidden recipient, draft fencing, confirmation and mixed result; unchanged selection');

    await checkSelectedNativeAudit({ page,visible,shot,cdp });
    // Narrow: same menu, then run the check for a member already at cap.
    await page.getByLabel('Search roster',{exact:true}).fill('Alder Reach');
    await checkbox('Alder Reach').uncheck();
    await page.getByLabel('Search roster',{exact:true}).fill('Northglass');
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('button',{name:'Actions for selected nations',exact:true}).tap();
    const singleChooser = page.getByRole('dialog',{name:'1 selected · Actions',exact:true});
    const spyOption = singleChooser.getByRole('option').filter({hasText:'Overdue spy purchases'});
    await visible(spyOption);
    await singleChooser.evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished.catch(() => {}))));
    await shot('roster-selected-actions-narrow');
    await spyOption.tap();
    await visible(auditEditor);
    await auditEditor.getByRole('heading',{name:'/audit hasnotboughtspies',exact:true}).tap();
    const [emptyAudit] = await Promise.all([
        page.waitForRequest(auditRequest),
        auditEditor.getByRole('button',{name:/^Run\b/}).click({timeout:10000}),
    ]);
    assert.equal(new URL(emptyAudit.url()).searchParams.get('nations'),'nation:92002');
    await visible(auditEditor.getByText('No results found',{exact:true}));
    await shot('roster-audit-empty-narrow');
    await auditEditor.getByRole('button',{name:'Close',exact:true}).tap();
    await auditEditor.waitFor({state:'hidden'});
    assert.equal(await checkbox('Northglass').isChecked(),true);
    await page.getByRole('button',{name:'Clear',exact:true}).tap();
    await page.getByLabel('Search roster',{exact:true}).fill('');
    await page.setViewportSize({width:1440,height:900});
    console.log('PASS selected staff spy audit: exact hidden group, actual counts/mentions, narrow empty result and preserved selection');

    console.log('PASS contextual nation actions: searched row action, exact independent subject, selected set with list, preserved selection and touch chooser');
    // Current CORE-05 owns the actual alliance links. Follow the link to its
    // configured result and choose the shared roster continuation.
    await page.getByRole('link', { name:'Home', exact:true }).first().click();
    await page.getByRole('link', { name:'Your alliance: Copper Coast', exact:true }).click();
    await page.getByRole('link', { name:'2 Applicants', exact:true }).click();
    const compare = page.getByRole('link', { name:'Compare nations', exact:true });
    const href = await compare.getAttribute('href');
    assert.ok(href && decodeURIComponent(href).includes('/nations/AA:91001,#position=1'));
    await compare.click();
    await visible(page.getByRole('heading', { name:'Applicants', exact:true }));
    await visible(nation('Fern Crossing'));
    await visible(nation('Cairn Bay'));
    await nation('Low Lantern').waitFor({state:'hidden'});
    await shot('roster-alliance-applicants');

    // Use the ordinary applicant result to choose a real alliance position.
    // A combined operation returning missing game credentials is not success.
    const chooseRank = async (name, target = 'Member') => {
        await page.getByRole('button',{name:'Actions for '+name,exact:true}).click();
        const picker = page.getByRole('dialog',{name:name+' · Actions',exact:true});
        const search = picker.getByRole('combobox',{name:'Search nation actions',exact:true});
        await search.fill('nation set rank');
        const label = picker.getByRole('option').filter({hasText:'Change alliance position'});
        await visible(label);
        await label.click();
        const rank = page.getByRole('dialog',{name:new RegExp('Change alliance position · '+name)});
        await visible(rank);
        assert.equal(await rank.locator('[data-arg-name="nation"],[data-arg-name="force"]').count(),0);
        const position = rank.getByRole('combobox',{name:/New position/i});
        await position.selectOption({label:target});
        await rank.getByRole('heading').first().click();
        return rank;
    };
    const submitRankReview = async (rank,id) => {
        await rank.getByRole('button',{name:'Change position',exact:true}).click();
        await visible(rank.getByRole('button',{name:'Confirm change',exact:true}));
        const [request] = await Promise.all([page.waitForRequest(commandRequest('nation set rank')),rank.getByRole('button',{name:'Confirm change',exact:true}).click()]);
        const values = new URL(request.url()).searchParams;
        assert.equal(values.get('nation'),'nation:'+id);
        assert.match(values.get('position'),/^(?:91001:)?910011$/);
        assert.notEqual(values.get('force')?.toLowerCase(),'true');
        await visible(rank.getByText(/Failed \d+ checks/));
        return values;
    };
    const confirmRank = async (rank,id) => {
        const [request] = await Promise.all([page.waitForRequest(commandRequest('nation set rank')),rank.getByRole('button',{name:'Confirm',exact:true}).click()]);
        const values = new URL(request.url()).searchParams;
        assert.equal(values.get('nation'),'nation:'+id);
        assert.match(values.get('position'),/^(?:91001:)?910011$/);
        assert.equal(values.get('force')?.toLowerCase(),'true');
        return values;
    };

    await checkbox('Cairn Bay').check();
    const combined = await chooseRank('Cairn Bay');
    const combinedArgs = await submitRankReview(combined,92103);
    assert.notEqual(combinedArgs.get('doNotUpdateDiscord')?.toLowerCase(),'true');
    await confirmRank(combined,92103);
    await visible(combined.getByText(/No api key found/).last());
    await shot('roster-rank-game-write-refused');
    await combined.getByRole('button',{name:'Close',exact:true}).click();
    await combined.waitFor({state:'hidden'});
    await visible(nation('Cairn Bay'));
    assert.equal(await checkbox('Cairn Bay').isChecked(),true);

    // A different, unselected applicant and deliberate game-only choice.
    await page.setViewportSize({width:390,height:844});
    const gameOnly = await chooseRank('Fern Crossing');
    const gameOnlyField = gameOnly.locator('[data-arg-name="doNotUpdateDiscord"]');
    if (!await gameOnlyField.isVisible()) await gameOnly.getByLabel('Optional arguments').selectOption('arg:doNotUpdateDiscord');
    await gameOnlyField.getByRole('radio',{name:'True',exact:true}).click();
    const gameArgs = await submitRankReview(gameOnly,92101);
    assert.equal(gameArgs.get('doNotUpdateDiscord')?.toLowerCase(),'true');
    await shot('roster-rank-game-only-review-narrow');
    const promoted = await confirmRank(gameOnly,92101);
    assert.equal(promoted.get('doNotUpdateDiscord')?.toLowerCase(),'true');
    await visible(gameOnly.getByText(/Set to Member/).last());
    await visible(gameOnly.getByText('Current: Member',{exact:true}));
    await shot('roster-rank-game-only-result-narrow');
    await gameOnly.getByRole('button',{name:'Close',exact:true}).click();
    await gameOnly.waitFor({state:'hidden'});
    // The applicant-only population is refreshed after the real action result;
    // the changed nation disappears and the independently checked one remains.
    await nation('Fern Crossing').waitFor({state:'hidden'});
    assert.equal(await checkbox('Cairn Bay').isChecked(),true);
    await shot('roster-rank-applicant-readback');
    // Verify a custom position changes while the coarse member rank does not.
    await page.setViewportSize({width:1440,height:900});
    if (!await rosterLink.isVisible()) await page.getByRole('button',{name:'Internal Affairs',exact:true}).click();
    await rosterLink.click();
    await visible(members);
    await visible(nation('Fern Crossing'));
    // Wait for the refreshed route population, not its cached pre-promotion row.
    await visible(page.getByRole('button',{name:/^Members 5/}));
    const veteran = await chooseRank('Fern Crossing','Veteran');
    await visible(veteran.getByText('Current: Member',{exact:true}));
    await veteran.getByRole('button',{name:'Change position',exact:true}).click();
    const [memberRank] = await Promise.all([page.waitForRequest(commandRequest('nation set rank')),veteran.getByRole('button',{name:'Confirm change',exact:true}).click()]);
    const memberRankArgs = new URL(memberRank.url()).searchParams;
    assert.equal(memberRankArgs.get('nation'),'nation:92101');
    assert.match(memberRankArgs.get('position'),/^(?:91001:)?910012$/);
    assert.notEqual(memberRankArgs.get('force')?.toLowerCase(),'true');
    await visible(veteran.getByText(/Set to Veteran/).last());
    await visible(veteran.getByText('Current: Veteran',{exact:true}));
    await shot('roster-rank-custom-position-readback');
    await veteran.getByRole('button',{name:'Close',exact:true}).click();
    await veteran.waitFor({state:'hidden'});
    await visible(nation('Fern Crossing'));
    console.log('PASS exact individual position: real position query, combined-action failure, game-only confirmation, refreshed applicant population, custom same-rank readback and independent selection');

    await page.setViewportSize({width:1440,height:900});
    // An explicitly inspected alliance must not replace the managed guild.
    const origin = new URL(page.url()).origin;
    await page.goto(origin + '/#/nations/' + encodeURIComponent('AA:91002,#position>1,#vm_turns=0'));
    await visible(page.getByRole('heading', { name:'Members (excluding VM)', exact:true }));
    await visible(nation('Greypoint'));
    await nation('Alder Reach').waitFor({state:'hidden'});
    await visible(page.getByText('Copper Coast | Alliance', {exact:true}));
    await shot('roster-external');

    // Selecting a public row does not expose managed commands.
    await checkbox('Greypoint').check();
    await checkPublicRosterBoundary({page,visible,checkbox});
    console.log('PASS native audit report: two checks, exact hidden group, remedy detail and external exclusion');

    // This is a clean synthetic browser identity, never a live sign-out.
    await page.context().clearCookies();
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const selected = 'https://politicsandwar.com/nation/id=92101,https://politicsandwar.com/nation/id=92005';
    await page.goto(origin + '/#/nations/' + encodeURIComponent(selected));
    await page.reload();
    await visible(page.getByRole('heading', { name:'Chosen nations', exact:true }));
    await visible(nation('Fern Crossing'));
    await visible(nation('Greypoint'));
    assert.equal(await page.getByRole('button', { name: 'Inspect Greypoint', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Actions for Greypoint', exact: true }).count(), 0);
    await nation('Low Lantern').waitFor({state:'hidden'});
    await checkbox('Greypoint').check();
    await visible(page.getByText('1 selected', {exact:true}));
    assert.equal(await page.getByRole('button',{name:'Look up selected',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Audit selected',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Actions for selected nations',exact:true}).count(),0);
    await shot('roster-public');

    await page.goto(origin + '/#/nations/' + encodeURIComponent('*'));
    await visible(page.getByRole('heading', {name:'Compare nations',exact:true}));
    await nation('Fern Crossing').waitFor({state:'hidden'});
    await page.goto(origin + '/#/members');
    await visible(members);
    await visible(page.getByRole('link', {name:'Browse nations',exact:true}));
    await nation('Greypoint').waitFor({state:'hidden'});
    // Large, actual DBNation-shaped projection: direct picker → real query →
    // numeric filter and sort; selected identity does not depend on the view.
    await page.goto(origin + '/#/nations/' + encodeURIComponent('AA:91003'));
    await page.setViewportSize({width:1440,height:900});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await visible(nation('Cedar 001'));
    await checkbox('Cedar 001').check();
    await addMeasure('getaircraft');
    const picker = page.getByRole('dialog',{name:'Choose DBNation placeholder',exact:true});
    const search = picker.getByPlaceholder('Search placeholder path, description, or arg name');
    const aircraft = page.getByRole('columnheader',{name:/^aircraft\b/i});
    await visible(aircraft);
    await visible(page.getByText('1 selected',{exact:true}));
    assert.equal(await checkbox('Cedar 001').isChecked(),true);
    await shot('roster-large-aircraft');
    await page.getByLabel('Filter column',{exact:true}).selectOption('placeholder:{getaircraft}');
    await page.getByLabel('Column filter',{exact:true}).fill('>2500');
    await nation('Cedar 001').waitFor({state:'hidden'});
    await visible(page.getByText(/1 selected.*1 hidden/));
    await visible(page.getByRole('button',{name:/Select \d+ matching/}));
    await aircraft.getByRole('button').click();
    await shot('roster-large-filtered');
    await page.getByRole('button',{name:'Review selection',exact:true}).click();
    await visible(nation('Cedar 001'));
    assert.equal(await checkbox('Cedar 001').isChecked(),true);
    await page.setViewportSize({width:390,height:844});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    await shot('roster-large-selection-phone');
    await page.setViewportSize({width:1440,height:900});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await page.getByRole('button',{name:'Columns',exact:true}).click();
    const editor = page.getByRole('dialog',{name:'Customize columns',exact:true});
    await visible(editor);
    await editor.locator('[data-expression="{getaircraft}"]').click();
    await editor.getByRole('form',{name:'Edit column',exact:true}).getByRole('button',{name:'Choose measure',exact:true}).click();
    await visible(picker);
    await search.fill('gettanks');
    await picker.getByRole('option').filter({hasText:/gettanks/i}).first().click();
    await editor.getByRole('button',{name:'Save column',exact:true}).click();
    await editor.getByRole('button',{name:'Save',exact:true}).last().click();
    await visible(page.getByRole('columnheader',{name:/tanks/i}));
    assert.equal(await page.getByRole('columnheader',{name:/^aircraft\b/i}).count(),0);
    assert.equal(await checkbox('Cedar 001').isChecked(),true);
    await shot('roster-large-replacement');

    // HTTP success with a formatter-wide error is not a committed measure.
    // The preceding checked result remains intact and the failed edit can be discarded.
    await addMeasure('getspies');
    const rejected = page.getByRole('alert').filter({hasText:'Could not load new columns.'});
    await visible(rejected);
    await visible(page.getByRole('columnheader',{name:/tanks/i}));
    assert.equal(await page.getByRole('columnheader',{name:/^spies\b/i}).count(),0);
    assert.equal(await checkbox('Cedar 001').isChecked(),true);
    await shot('roster-large-rejected-column');
    await page.getByRole('button',{name:'Discard changes',exact:true}).click();
    await rejected.waitFor({state:'hidden'});
    assert.equal(await checkbox('Cedar 001').isChecked(),true);
    console.log('PASS rejected formatter preserves previous roster and selection; discard restores editability');
    console.log('PASS roster real measure addition, large comparison, numeric filter and selection continuity');
    console.log('PASS roster: membership/activity, exact selection and review, narrow comparison, actual alliance link, external and signed-out explicit populations, no implicit global');
}
