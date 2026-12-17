import assert from 'node:assert/strict';

// Exercise normal actor-bound entry on the actual React app using lab-only tokens.
export async function checkAuthReturn({ page, go, visible, api, shot }) {
    const raid = () => page.getByRole('main').getByRole('link', { name: /^Raid targets/ });
    const signOut = async () => {
        await go('/logout');
        await visible(page.getByRole('button', { name: 'Sign out', exact: true }));
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await visible(raid());
        assert.equal((await api('session')).error, 'No session record found');
    };
    const inputEmulation = await page.context().newCDPSession(page);
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await signOut();
    await raid().tap();
    await visible(page.getByRole('heading', { name: 'Raid targets' }));
    await page.getByRole('link', { name: 'Sign in', exact: true }).tap();
    await visible(page.getByText('Continue to Raid targets', { exact: true }));
    await shot('auth-return-raid-narrow');
    await page.getByRole('button', { name: 'Copy /web to clipboard' }).tap();
    await visible(page.getByText('Continue to Raid targets', { exact: true }));
    await go('/login/00000000-0000-4000-8000-000000000002?guild=900000000000000101');
    await page.waitForURL('**/#/raid');
    await visible(page.getByRole('heading', { name: 'Raid targets' }));
    assert.equal((await api('session')).nation, 92002);
    assert.ok(!JSON.stringify(await page.evaluate(() => history.state)).includes('00000000-0000-4000-8000-000000000002'));
    await shot('auth-return-raid-result-narrow');

    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    await signOut();
    await raid().click();
    await visible(page.getByRole('heading', { name: 'Raid targets' }));
    const rail = page.getByRole('navigation', { name: 'Primary navigation' });
    const announcements = rail.getByRole('link', { name: 'Announcements', exact: true });
    const member = rail.getByRole('button', { name: 'Member', exact: true });
    await visible(member);
    if (await member.getAttribute('aria-expanded') === 'false') await member.click();
    await visible(announcements);
    await announcements.click();
    await visible(page.getByText('Continue to Announcements', { exact: true }));
    await shot('auth-return-announcements-desktop');
    await page.getByRole('button', { name: 'Copy /web to clipboard' }).click();
    await go('/login/00000000-0000-4000-8000-000000000003');
    await visible(page.getByRole('main').getByRole('button', { name: 'Continue to Announcements', exact: true }));
    assert.match(page.url(), /#\/guild_select\?returnTo=%2Fannouncements$/);
    const copper = () => page.getByRole('radio', { name: /Copper Coast \| Alliance/ });
    await visible(copper());
    await shot('auth-first-guild-desktop');
    await copper().check();
    await page.getByRole('main').getByRole('button', { name: 'Continue to Announcements', exact: true }).click();
    await page.waitForURL('**/#/announcements');
    await visible(page.getByText('December city grants', { exact: true }));
    assert.equal((await api('session')).guild, '900000000000000101');
    await shot('auth-return-announcements-result');
    // Actual Discord-button initiation, but intercept the authorization URL before
    // any network request. Only the isolated lab receives the synthetic code.
    await signOut();
    await raid().click();
    await visible(page.getByRole('heading', { name: 'Raid targets' }));
    if (await member.getAttribute('aria-expanded') === 'false') await member.click();
    await announcements.click();
    await visible(page.getByText('Continue to Announcements', { exact: true }));
    const appOrigin = new URL(page.url()).origin;
    const discordPattern = 'https://discord.com/api/oauth2/authorize?*';
    await page.route(discordPattern, async route => {
        const state = new URL(route.request().url()).searchParams.get('state');
        assert.ok(state);
        const callback = new URL(appOrigin);
        callback.searchParams.set('code', 'lab-fixture-oauth-code');
        callback.searchParams.set('state', state);
        callback.hash = '/oauth2';
        await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await page.getByRole('button', { name: 'Sign in with Discord' }).click();
    await visible(page.getByRole('heading', { name: 'Link your nation' }));
    await page.unroute(discordPattern);
    assert.equal((await api('session')).nation, undefined);
    assert.equal(new URL(page.url()).search, '');
    await visible(page.getByRole('combobox').first());
    await shot('auth-discord-only-registration');
    await page.setViewportSize({ width: 390, height: 844 });
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await shot('auth-discord-registration-narrow');
    await page.getByRole('combobox').first().tap();
    await page.getByText('Alder Reach', { exact: true }).last().tap();
    await visible(page.getByRole('link', { name: /Alder Reach.*Nation #92001/ }));
    await page.getByRole('button', { name: 'Verify & link' }).tap();
    await visible(page.getByRole('alert').filter({ hasText: 'Discord Username does not match' }));
    await shot('auth-registration-proof-rejected-narrow');
    assert.equal((await api('session')).nation, undefined);
    await page.getByRole('button', { name: 'Change nation' }).tap();
    await page.getByRole('combobox').first().tap();
    await page.getByText('Northglass', { exact: true }).last().tap();
    assert.equal(await page.getByRole('alert').filter({ hasText: 'Discord Username does not match' }).count(), 0);
    await shot('auth-registration-corrected-narrow');
    await page.getByRole('button', { name: 'Verify & link' }).tap();
    await visible(page.getByRole('main').getByRole('button', { name: 'Continue to Announcements', exact: true }));
    const eligible = (await api('input_options', { type: 'SessionGuild' })).key_string;
    assert.deepEqual(eligible, ['900000000000000101']);
    assert.equal((await api('input_options', { type: 'Guild' })).key_string.length, 2);
    assert.ok((await api('set_guild', { guild: '900000000000000102' })).error);
    await visible(copper());
    assert.equal(await page.getByRole('radio', { name: /Harbor Council/ }).count(), 0);
    assert.equal(await copper().isChecked(), true);
    await shot('auth-single-eligible-guild-narrow');
    await page.getByRole('main').getByRole('button', { name: 'Continue to Announcements', exact: true }).tap();
    await page.waitForURL('**/#/announcements');
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    await visible(page.getByText('December city grants', { exact: true }));
    assert.equal((await api('session')).nation, 92002);
    await shot('auth-registration-return');
    // Start a normal first-server journey, then replace the shared account in
    // another tab before confirming the selection in this one.
    await signOut();
    await raid().click();
    await visible(page.getByRole('heading', { name: 'Raid targets' }));
    if (await member.getAttribute('aria-expanded') === 'false') await member.click();
    await announcements.click();
    await visible(page.getByText('Continue to Announcements', { exact: true }));
    await page.getByRole('button', { name: 'Copy /web to clipboard' }).click();
    await go('/login/00000000-0000-4000-8000-000000000003');
    await visible(page.getByRole('main').getByRole('button', { name: 'Continue to Announcements', exact: true }));
    await copper().check();
    const otherTab = await page.context().newPage();
    try {
        await otherTab.goto(appOrigin + '/#/login/00000000-0000-4000-8000-000000000001');
        await otherTab.waitForURL('**/#/home');
        await page.waitForURL('**/#/guild_select');
        await visible(page.getByRole('heading', { name: 'Select server', exact: true }));
        assert.notEqual((await api('session')).nation, 92002);
        const select = page.getByRole('main').getByRole('button', { name: 'Continue', exact: true });
        assert.equal(await select.isDisabled(), true);
        assert.equal(await page.getByRole('main').getByRole('button', { name: 'Continue to Announcements', exact: true }).count(), 0);
        await copper().check();
        await select.click();
        await page.waitForURL('**/#/home');
        await shot('auth-other-tab-discarded-return');
    } finally {
        await otherTab.close();
    }
    console.log('PASS ordinary public and guild activity sign-in return; direct registration, proof failure, eligible first guild, actual result and external account change');
}
