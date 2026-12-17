import assert from 'node:assert/strict';

export async function checkSettings({ page, reset, visible, api, shot }) {
    const settingsPath = /settings(?:\?|$)/;
    const applicantOnly = process.env.LAB_APPLICANT_MAIL_ONLY === '1';
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const activate = locator => touch ? locator.tap() : locator.click();
    const search = () => page.getByPlaceholder(/search settings/i).first();
    const titles = {
        ALLIANCE_ID: 'Registered alliances',
        DEFENSE_WAR_CHANNEL: 'Defensive war alerts',
        RECRUIT_MESSAGE_SUBJECT: 'Recruitment message subject',
        RECRUIT_MESSAGE_CONTENT: 'Recruitment message',
        RECRUIT_MESSAGE_OUTPUT: 'Recruitment output channel',
        RECRUIT_MESSAGE_DELAY: 'Recruitment delay',
        MAIL_NEW_APPLICANTS_SUBJECT: 'Applicant mail subject',
        MAIL_NEW_APPLICANTS_TEXT: 'Applicant mail message',
    };
    const title = key => titles[key];
    const row = key => page.locator(`[data-settings-item-key="setting-${key}"]:visible`);
    const open = async () => {
        const link = page.getByRole('link', {name: 'Server Settings', exact: true}).first();
        if (!await link.isVisible()) await page.getByRole('button', {name: 'Server', exact: true}).click();
        await link.click();
        await page.waitForURL(settingsPath);
        await visible(search());
    };
    const find = async key => {
        await search().fill(key);
        await visible(row(key));
    };
    const edit = async key => {
        await find(key);
        const button = row(key).getByRole('button', { name: new RegExp('^(Edit|Set|Change|Repair) ' + title(key) + '$') }).first();
        await button.click();
        const dialog = page.getByRole('dialog').last();
        await visible(dialog);
        return dialog;
    };
    const read = async key => {
        const args = { type: 'GuildSetting', selection_str: key, columns: ['{getvalueraw(checkDelegate:false)}', '{hasinvalidvalue(checkDelegate:false)}'] };
        const payload = (await api('query', {queries: JSON.stringify([['table', args]])})).results[0];
        assert.ok(!payload.error, payload.error);
        return payload.cells[1];
    };
    const submissions = [];
    const recruitTests = [];
    const deletions = [];
    const record = request => {
        const url = new URL(request.url());
        const command = decodeURIComponent(url.pathname).replaceAll('/', ' ');
        if (command === ' sse settings info') {
            submissions.push(Object.fromEntries(url.searchParams));
        } else if (command === ' sse mail recruit') {
            recruitTests.push(Object.fromEntries(url.searchParams));
        } else if (command === ' sse settings delete') {
            deletions.push(Object.fromEntries(url.searchParams));
        }
    };
    page.on('request', record);
    try {
        await reset('officer');
        page.setDefaultTimeout(12000);
        await open();
        await visible(row('ALLIANCE_ID'));
        await shot('settings-entry-desktop');
        const catalogArgs = { type: 'GuildSetting', selection_str: '*', columns: ['{name}'] };
        const catalog = (await api('query', {queries: JSON.stringify([['table', catalogArgs]])})).results[0];
        assert.ok(!catalog.error, catalog.error);
        assert.equal(catalog.cells.length - 1, 121, 'full actual setting population');
        // Filters are independent, and selecting the check utility is not a write.
        const filter = page.getByRole('combobox', {name:'Filter settings',exact:true});
        const accessFilter = page.getByRole('combobox', {name:'Filter by edit status',exact:true});
        await filter.selectOption('invalid');
        await visible(row('DEFENSE_WAR_CHANNEL').getByRole('button', {name:'Repair Defensive war alerts'}));
        assert.equal(await row('ALLIANCE_ID').count(), 0);
        await accessFilter.selectOption('unavailable');
        await visible(page.getByText('No settings match the current search and filters.'));
        await accessFilter.selectOption('all');
        await filter.selectOption('all');
        await visible(row('ALLIANCE_ID'));
        await page.getByRole('button',{name:'More settings actions'}).click();
        await visible(page.getByRole('menuitem',{name:'Open settings table'}));
        await page.keyboard.press('Escape');
        await page.getByRole('button',{name:'Check settings',exact:true}).click();
        const checkDialog = page.getByRole('dialog').last();
        await visible(checkDialog.getByRole('heading',{name:'Check settings'}));
        await checkDialog.getByRole('button',{name:'Unselect all',exact:true}).click();
        await checkDialog.getByRole('checkbox',{name:'Select Defensive war alerts',exact:true}).click();
        await checkDialog.getByRole('button',{name:/^Check selected/}).click();
        const checkedResult = checkDialog.getByText(/Stored value could not be parsed/).first();
        await visible(checkedResult);
        await checkedResult.scrollIntoViewIfNeeded();
        await shot('settings-check-result');
        await checkDialog.getByRole('button',{name:'View Defensive war alerts',exact:true}).click();
        await visible(row('DEFENSE_WAR_CHANNEL').getByRole('button',{name:'Repair Defensive war alerts'}));
        assert.equal(submissions.length,0);
        await search().fill('');
        // Ordinary category navigation works without knowing a key.
        await page.locator('button[title="Recruitment"]').first().click();
        await visible(row('RECRUIT_MESSAGE_SUBJECT'));
        await shot('settings-category-navigation');
        if (!applicantOnly) {
        const initialAlliance = await read('ALLIANCE_ID');
        assert.deepEqual(initialAlliance, ['91001', false]);
        const allianceDialog = await edit('ALLIANCE_ID');
        // Select the additional unregistered synthetic alliance by its name.
        const allianceInput = allianceDialog.getByRole('combobox').first();
        const selectedAlliances = allianceDialog.locator('[aria-label="Selected alliances"]');
        await visible(selectedAlliances.getByRole('button',{name:'Remove Copper Coast',exact:true}));
        await shot('settings-alliance-editor');
        await allianceInput.fill('Silver Meridian');
        await page.getByRole('option', {name:'Silver Meridian',exact:true}).last().click();
        await visible(selectedAlliances.getByRole('button',{name:'Remove Silver Meridian',exact:true}));
        assert.equal(await selectedAlliances.getByRole('button',{name:'Remove Copper Coast',exact:true}).count(),1);
        // Existing registration must be preserved, and reassignment reviewed.
        const review = allianceDialog.getByRole('checkbox').first();
        await visible(review);
        const save = allianceDialog.getByRole('button', {name:/^Save/}).first();
        assert.ok(await save.isDisabled(), 'registration has not been reviewed');
        await review.check();
        await shot('settings-alliance-review');
        await save.click();
        await visible(page.getByText(/Set .*ALLIANCE_ID.* to/).first());
        const sent = submissions.filter(s=>s.key==='ALLIANCE_ID');
        assert.equal(sent.length, 1, 'one reviewed submission');
        assert.deepEqual(sent[0].value.split(',').sort(), ['91001','91003']);
        assert.deepEqual((await read('ALLIANCE_ID'))[0].split(',').sort(), ['91001','91003']);
        await visible(allianceDialog.getByText('Copper Coast, Silver Meridian',{exact:true}));
        await shot('settings-alliance-result');
        await page.keyboard.press('Escape');
        await visible(row('ALLIANCE_ID').getByText('Copper Coast, Silver Meridian',{exact:true}));
        await visible(search());
        // Return to settings and change the invalid local channel.
        const originalChannel = await read('DEFENSE_WAR_CHANNEL');
        assert.deepEqual(originalChannel, ['<#900000000000000399>', true]);
        await page.setViewportSize({width:390,height:844});
        const channelDialog = await edit('DEFENSE_WAR_CHANNEL');
        // Only a current guild channel in which bot can talk may be a typed choice.
        const channelPicker = channelDialog.getByRole('combobox').first();
        await channelPicker.click();
        await visible(page.getByRole('option', {name:/#?war-alerts/}).last());
        await shot('settings-channel-picker-narrow');
        assert.equal(await page.getByRole('option', {name:/#?officer-private/}).count(), 0);
        await activate(page.getByRole('option', {name:/#?war-alerts/}).last());
        await page.getByRole('option', {name:/#?war-alerts/}).last().waitFor({state:'hidden'});
        await shot('settings-channel-editor-narrow');
        await activate(channelDialog.getByRole('button', {name:/^Save/}).first());
        await visible(page.getByText(/Set .*DEFENSE_WAR_CHANNEL.* to/).first());
        await visible(channelDialog.getByRole('link',{name:'#war-alerts',exact:true}));
        assert.equal(await channelDialog.getByText('Needs repair',{exact:true}).count(),0);
        await shot('settings-channel-result-narrow');
        assert.deepEqual(await read('DEFENSE_WAR_CHANNEL'), ['<#900000000000000301>', false]);
        const channelWrites = submissions.filter(s=>s.key==='DEFENSE_WAR_CHANNEL');
        assert.equal(channelWrites.length, 1);
        assert.match(channelWrites[0].value, /900000000000000301/);
        await page.keyboard.press('Escape');
        await visible(search());
        await find('DEFENSE_WAR_CHANNEL');
        await visible(row('DEFENSE_WAR_CHANNEL').getByRole('link',{name:'#war-alerts',exact:true}));
        await shot('settings-channel-readback-narrow');
        // Confirm the repaired value with the same explicit check on narrow view.
        await page.getByRole('button',{name:'Check settings',exact:true}).click();
        const recheck = page.getByRole('dialog').last();
        await recheck.getByRole('button',{name:'Unselect all',exact:true}).click();
        await recheck.getByRole('checkbox',{name:'Select Defensive war alerts',exact:true}).check();
        await recheck.getByRole('button',{name:/^Check selected/}).click();
        const cleanResult = recheck.getByText('No issues found',{exact:true});
        await visible(cleanResult);
        await cleanResult.scrollIntoViewIfNeeded();
        await shot('settings-check-result-narrow');
        await page.keyboard.press('Escape');
        // Continue from the browser's ordinary search into a concrete recruitment
        // message edit; the output is intentionally unset, so saving the message
        // does not send or schedule anything.
        await page.setViewportSize({width:1440,height:900});
        await search().fill('recruitment');
        await visible(row('RECRUIT_MESSAGE_SUBJECT'));
        await visible(row('RECRUIT_MESSAGE_CONTENT'));
        await visible(row('RECRUIT_MESSAGE_OUTPUT'));
        await visible(row('RECRUIT_MESSAGE_DELAY'));
        assert.deepEqual(await read('RECRUIT_MESSAGE_OUTPUT'), [null, false]);
        assert.equal(await page.getByRole('button',{name:'Send test mail',exact:true}).count(),0, 'test requires an output channel');
        await shot('settings-recruitment-group-desktop');
        // The blocker is a real prerequisite, and its named link focuses the actual setting.
        await row('RECRUIT_MESSAGE_DELAY').getByRole('link',{name:'Recruitment output channel',exact:true}).click();
        await page.waitForURL(/focus=RECRUIT_MESSAGE_OUTPUT/);
        await page.waitForFunction(() => document.querySelector('input[placeholder="Search settings"]')?.value === 'RECRUIT_MESSAGE_OUTPUT');
        await visible(row('RECRUIT_MESSAGE_OUTPUT').getByRole('button',{name:'Set Recruitment output channel',exact:true}));
        const recruitDialog = await edit('RECRUIT_MESSAGE_CONTENT');
        const editor = recruitDialog.locator('[contenteditable="true"]').first();
        await visible(editor);
        assert.ok(await recruitDialog.getByRole("button", {name:/^Save/}).first().isDisabled(), "unchanged message must not submit");
        const newMessage = 'Build your nation with Copper Coast. Ask our officers about joining.';
        await editor.click();
        await editor.press("Control+a");
        await editor.pressSequentially(newMessage);
        await editor.blur();
        // The shared editor has both editor-level and outward debounce; await the actual command value.
        await recruitDialog.getByText("Syntax & shortcuts", {exact:true}).click();
        await visible(recruitDialog.locator("details p.font-mono").filter({hasText:newMessage}));
        await shot('settings-recruitment-editor');
        await recruitDialog.getByRole('button', {name:/^Save/}).first().click();
        await visible(page.getByText(/Set .*RECRUIT_MESSAGE_CONTENT.* to/).first());
        const body = await read('RECRUIT_MESSAGE_CONTENT');
        assert.match(body[0], /Build your nation with Copper Coast/);
        assert.equal(body[1], false);
        const recruitWrites = submissions.filter(s=>s.key==='RECRUIT_MESSAGE_CONTENT');
        assert.equal(recruitWrites.length, 1);
        assert.match(recruitWrites[0].value, /Build your nation with Copper Coast/);
        await page.keyboard.press('Escape');
        await find('RECRUIT_MESSAGE_CONTENT');
        await visible(row('RECRUIT_MESSAGE_CONTENT').getByText(/Build your nation with Copper Coast/));
        assert.deepEqual(await read('RECRUIT_MESSAGE_OUTPUT'), [null, false]);
        await shot('settings-recruitment-readback');
        // Locutus requires output to send its actual test mail. Deliberately set
        // the channel first, using the real eligible-channel control. The
        // synthetic alliance's rank data explains why auto-recruitment is paused.
        const outputDialog = await edit('RECRUIT_MESSAGE_OUTPUT');
        const outputPicker = outputDialog.getByRole('combobox').first();
        await outputPicker.click();
        await visible(page.getByRole('option',{name:/#?recruitment-log/}).last());
        await page.getByRole('option',{name:/#?recruitment-log/}).last().click();
        await page.getByRole('option',{name:/#?recruitment-log/}).last().waitFor({state:'hidden'});
        await shot('settings-recruitment-output');
        await outputDialog.getByRole('button',{name:/^Save/}).first().click();
        await visible(page.getByText(/Set .*RECRUIT_MESSAGE_OUTPUT.* to/).first());
        assert.deepEqual(await read('RECRUIT_MESSAGE_OUTPUT'), ['<#900000000000000304>', false]);
        const outputWrites = submissions.filter(s=>s.key==='RECRUIT_MESSAGE_OUTPUT');
        assert.equal(outputWrites.length,1);
        assert.match(outputWrites[0].value,/900000000000000304/);
        await page.keyboard.press('Escape');
        await find('RECRUIT_MESSAGE_OUTPUT');
        await visible(row('RECRUIT_MESSAGE_OUTPUT').getByRole('link',{name:'#recruitment-log',exact:true}));
        const testButton = row('RECRUIT_MESSAGE_OUTPUT').getByRole('button',{name:'Send test mail',exact:true});
        await visible(testButton);
        await testButton.click();
        const sendTest = row('RECRUIT_MESSAGE_OUTPUT').getByRole('button',{name:'Send to bot creator',exact:true});
        await visible(sendTest);
        assert.equal(recruitTests.length,0,'test mail must not be sent until explicitly confirmed');
        await shot('settings-recruitment-test-review');
        await sendTest.click();
        await visible(page.getByText(/SUCCESS: See in-game to confirm message formatting/).first());
        await visible(page.getByText(/No active leader\/heir \(non gray\) found in the alliance/).first());
        assert.equal(recruitTests.length,1,'one explicitly confirmed test');
        assert.deepEqual(recruitTests[0],{},'actual command has no alternate recipient argument');
        await shot('settings-recruitment-test-result');
        await page.keyboard.press('Escape');
        await visible(row('RECRUIT_MESSAGE_OUTPUT'));

        // Restore the lab fixture's original disabled state by the actual
        // setting deletion; neither saving the body nor sending the test does it.
        await row('RECRUIT_MESSAGE_OUTPUT').getByRole('button',{name:'Disable',exact:true}).click();
        const disable = row('RECRUIT_MESSAGE_OUTPUT').getByRole('button',{name:'Disable automatic recruitment?',exact:true});
        await visible(disable);
        assert.equal(deletions.length,0);
        await disable.click();
        await visible(page.getByText(/Deleted .*RECRUIT_MESSAGE_OUTPUT/).first());
        assert.deepEqual(await read('RECRUIT_MESSAGE_OUTPUT'), [null,false]);
        assert.equal(deletions.filter(d=>d.key==='RECRUIT_MESSAGE_OUTPUT').length,1);
        await page.keyboard.press('Escape');
        await visible(row('RECRUIT_MESSAGE_OUTPUT').getByText('Not set',{exact:true}));
        assert.equal(await page.getByRole('button',{name:'Send test mail',exact:true}).count(),0);
        await shot('settings-recruitment-disabled');
        }


        // Applicant automation is a separate setting: unset -> explicit false -> content -> true -> false.
        const flag = 'MAIL_NEW_APPLICANTS';
        const subject = 'MAIL_NEW_APPLICANTS_SUBJECT';
        const message = 'MAIL_NEW_APPLICANTS_TEXT';
        const openActivation = async (label, action) => {
            if ((await search().inputValue()).toLowerCase().replaceAll('_',' ') !== 'mail new applicants') await search().fill('mail new applicants');
            const control = row(flag).getByRole('button', {name: label + ' Mail new applicants', exact:true});
            await visible(control);
            await activate(control);
            const dialog = page.getByRole('dialog').last();
            await visible(dialog.getByRole('button', {name: action, exact:true}));
            return dialog;
        };
        const saveActivation = async (dialog, action, expected) => {
            await activate(dialog.getByRole('button', {name: action, exact:true}));
            await visible(page.getByText(/Set .*MAIL_NEW_APPLICANTS.* to/).first());
            await visible(dialog.getByText(expected === 'true' ? 'Enabled' : 'Disabled', {exact:true}));
            assert.deepEqual(await read(flag), [expected, false]);
            assert.ok(await dialog.getByRole('button', {name: action, exact:true}).isDisabled(), 'no repeat write after readback');
            await page.keyboard.press('Escape');
            await visible(row(flag).getByText(expected === 'true' ? 'Enabled' : 'Disabled', {exact:true}));
        };
        await search().fill('mail new applicants');
        await visible(row(flag).getByText('Not set (off)', {exact:true}));
        await visible(row(subject).getByRole('link', {name:'set applicant mail to disabled'}));
        assert.deepEqual(await read(flag), [null, false]);
        await shot('settings-applicant-unset');
        // Follow prerequisite from the ordinary subject row, not an expert command.
        await row(subject).getByRole('link',{name:'set applicant mail to disabled'}).click();
        await page.waitForURL(/focus=MAIL_NEW_APPLICANTS/);
        await page.waitForFunction(() => document.querySelector('input[placeholder="Search settings"]')?.value === 'MAIL_NEW_APPLICANTS');
        await visible(row(flag));
        let activation = await openActivation('Set disabled', 'Save disabled');
        await saveActivation(activation, 'Save disabled', 'false');
        await visible(row(subject).getByRole('button', {name:'Set Applicant mail subject'}));
        await visible(row(message).getByRole('button', {name:'Set Applicant mail message'}));
        await visible(row(subject).getByText('Default: Joining [alliance name]', {exact:true}));
        await shot('settings-applicant-disabled-default');
        // Default activation is a deliberate choice, not a side effect of saving content.
        activation = await openActivation('Enable', 'Enable applicant mail');
        await visible(activation.getByText('Default Discord join instructions', {exact:true}));
        await page.keyboard.press('Escape');
        assert.deepEqual(await read(flag), ['false', false]);
        assert.equal(submissions.filter(s=>s.key===flag).length, 1);
        activation = await openActivation('Enable', 'Enable applicant mail');
        await saveActivation(activation, 'Enable applicant mail', 'true');
        activation = await openActivation('Disable', 'Disable applicant mail');
        await saveActivation(activation, 'Disable applicant mail', 'false');
        const subjectDialog = await edit(subject);
        await subjectDialog.getByRole('button', {name:'Edit as text',exact:true}).click();
        await subjectDialog.getByRole('textbox',{name:'Setting value text'}).fill('Welcome to Copper Coast, {leader}');
        await subjectDialog.getByRole('button',{name:/^Save/}).first().click();
        await visible(page.getByText(/Set .*MAIL_NEW_APPLICANTS_SUBJECT.* to/).first());
        await visible(subjectDialog.getByText('Welcome to Copper Coast, {leader}', {exact:true}));
        assert.deepEqual(await read(subject), ['Welcome to Copper Coast, {leader}', false]);
        assert.deepEqual(await read(flag), ['false', false]);
        await page.keyboard.press('Escape');
        const bodyDialog = await edit(message);
        const applicantEditor = bodyDialog.locator('[contenteditable="true"]').first();
        await visible(applicantEditor);
        await applicantEditor.click();
        const customBody = 'Welcome, {leader}! Join our Discord to meet the officers.';
        await applicantEditor.press('Control+a');
        await applicantEditor.pressSequentially(customBody);
        await applicantEditor.blur();
        await bodyDialog.getByText('Syntax & shortcuts',{exact:true}).click();
        await visible(bodyDialog.locator('details p.font-mono').filter({hasText:customBody}));
        await bodyDialog.getByRole('button',{name:/^Save/}).first().click();
        await visible(page.getByText(/Set .*MAIL_NEW_APPLICANTS_TEXT.* to/).first());
        const savedBody = await read(message);
        assert.match(savedBody[0], /Join our Discord/);
        assert.deepEqual(await read(flag), ['false',false]);
        await page.keyboard.press('Escape');
        await search().fill('mail new applicants');
        await visible(row(message).getByText(/Join our Discord/));
        await shot('settings-applicant-custom-disabled');
        await page.setViewportSize({width:390,height:844});
        activation = await openActivation('Enable', 'Enable applicant mail');
        await visible(activation.getByText('Welcome to Copper Coast, {leader}', {exact:true}));
        await visible(activation.getByText(/Join our Discord/));
        assert.deepEqual(await read(flag), ['false',false]);
        await activation.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {}))));
        await shot('settings-applicant-enable-review-narrow');
        await saveActivation(activation, 'Enable applicant mail', 'true');
        await shot('settings-applicant-enabled-narrow');
        activation = await openActivation('Disable', 'Disable applicant mail');
        await saveActivation(activation, 'Disable applicant mail', 'false');
        assert.deepEqual(await read(subject), ['Welcome to Copper Coast, {leader}', false]);
        assert.deepEqual(await read(message), savedBody);
        assert.deepEqual(submissions.filter(s=>s.key===flag).map(s=>s.value), ['false','true','false','true','false']);
        assert.equal(deletions.filter(s=>s.key===flag).length,0, 'disable must retain the prerequisite');
        await shot('settings-applicant-disabled-narrow');
        await page.getByRole('button',{name:'Categories',exact:true}).click();
        await visible(page.getByRole('dialog').getByRole('button',{name:'War alerts',exact:false}).first());
        await shot('settings-category-drawer-narrow');
        await page.keyboard.press('Escape');

        await page.setViewportSize({width:1440,height:900});
        await reset('member');
        await open();
        await find('ALLIANCE_ID');
        assert.equal(await row('ALLIANCE_ID').getByRole('button',{name:/^(Edit|Set) Registered alliances/}).count(), 0);
        await visible(row('ALLIANCE_ID').getByText(/required role: ADMIN/));
        assert.equal(await page.getByRole('dialog').count(),0);
        await search().fill('mail new applicants');
        await visible(row(flag).getByText('Unavailable',{exact:true}));
        assert.equal(await row(flag).getByRole('button',{name:/^(Set disabled|Enable|Disable) Mail new applicants$/}).count(),0);
        await visible(row(subject).getByText('Unavailable',{exact:true}));
        assert.equal(submissions.length, applicantOnly ? 7 : 11);
        assert.equal(recruitTests.length, applicantOnly ? 0 : 1);
        assert.equal(deletions.length, applicantOnly ? 0 : 1);
        await shot('settings-permission-denied');
        console.log(applicantOnly ? 'PASS applicant mail activation, default/custom content, disable and denied setting edit.' : 'PASS full catalog, reviewed alliance set, eligible narrow channel repair, recruitment message edit/readback, confirmed test result and disable, applicant activation/disable and denied setting edit.');
    } finally {
        page.off('request', record);
    }
}
