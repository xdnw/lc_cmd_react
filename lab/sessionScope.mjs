import assert from 'node:assert/strict';

// Exercises the actual application, not a second session UI. Also called by the
// full lab walkthrough so the same scope checks don't depend on adjacent tasks.
export async function checkSessionScope({ page, go, visible, api, shot }) {
    const title = 'December city grants';
    // Normal entry, then a legacy argument URL and a public command search.
    // Use only synthetic strings and ensure the current entry carries no args.
    await go('/');
    await visible(page.getByRole('main').getByText('Raid targets', { exact: true }));
    await go('/command/me?apiKey=synthetic-scope-check-secret');
    await page.waitForFunction(() => !location.hash.includes('synthetic-scope-check-secret'));
    assert.ok(!JSON.stringify(await page.evaluate(() => history.state)).includes('synthetic-scope-check-secret'));
    await go('/commands?q=raid');
    await page.waitForFunction(() => !location.hash.includes('q=raid'));
    assert.ok(!JSON.stringify(await page.evaluate(() => history.state)).includes('q=raid'));
    await visible(page.getByLabel('Command list search'));
    assert.equal(await page.getByLabel('Command list search').inputValue(), 'raid');
    assert.equal(await page.locator('[data-recent-page-key*="synthetic-scope-check-secret"]').count(), 0);
    console.log('PASS legacy command URL scrub and same-scope search handoff');
    await go('/announcements');
    await visible(page.getByText(title, { exact: true }));
    await go('/guild_select');
    await visible(page.getByRole('heading', { name: 'Switch server', exact: true }));
    const guildOptions = await api('input_options', { type: 'Guild' });
    assert.equal(guildOptions.key_string[1], '900000000000000102');
    await visible(page.getByRole('radio', { name: /Harbor Council/ }));
    await shot('scope-picker-desktop');
    await page.getByRole('radio', { name: /Harbor Council/ }).check();

    // Hold the session readback until the transition's loading state has been
    // observed. No artificial backend state: this only delays fixture response.
    let release;
    let captured;
    const responseHeld = new Promise(resolve => { release = resolve; });
    const responseReady = new Promise(resolve => { captured = resolve; });
    const holdSession = async route => {
        const response = await route.fetch();
        captured();
        await responseHeld;
        await route.fulfill({ response }).catch(() => {});
    };
    await page.route('**/api/session', holdSession, { times: 1 });
    await page.evaluate(() => { window.__scopeCheckSentinel = true; });
    await page.getByRole('button', { name: 'Switch server', exact: true }).click();
    try {
        await Promise.race([responseReady, new Promise((_, reject) => setTimeout(() => reject(new Error('No session readback request observed')), 15000))]);
        await visible(page.getByRole('status').getByText(/Checking account and server/));
        await shot('scope-pending');
    } finally { release(); }
    await page.waitForURL('**/#/home');
    await visible(page.getByText('Harbor Council | Restricted', { exact: true }));
    assert.equal((await api('session')).guild, guildOptions.key_string[1]);
    assert.equal(await page.evaluate(() => window.__scopeCheckSentinel), true);
    assert.match((await api('balance')).error, /not available/);
    assert.deepEqual((await api('bank_access')).access, {});
    await page.goBack();
    await visible(page.getByText(/member access is not available/));
    assert.equal(await page.getByText(title, { exact: true }).isVisible(), false);
    assert.equal(await page.evaluate(() => window.__scopeCheckSentinel), true);
    await shot('scope-denied-desktop');
    await page.reload();
    await visible(page.getByText(/member access is not available/));
    console.log('PASS warmed private announcements, ordinary guild switch, browser back and reload');

    // Confirm logout is a deliberate action and use the real token callback to
    // select a different fixture account. Tokens are fake, lab-only UUIDs.
    await page.setViewportSize({ width: 390, height: 844 });
    await go('/logout');
    await visible(page.getByRole('button', { name: 'Sign out', exact: true }));
    assert.equal((await api('session')).nation, 92001, 'opening a logout URL is not a mutation');
    await shot('scope-sign-out-narrow');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await visible(page.getByRole('main').getByText('Raid targets', { exact: true }));
    assert.equal((await api('session')).error, 'No session record found');
    await go('/login/00000000-0000-4000-8000-000000000002?guild=900000000000000101');
    await visible(page.getByText('Copper Coast | Alliance', { exact: true }));
    assert.ok(!page.url().includes('00000000-0000-4000-8000-000000000002'));
    assert.equal((await api('session')).nation, 92002);
    await go('/announcements');
    await visible(page.getByText(title, { exact: true }));
    await shot('scope-officer-narrow');
    console.log('PASS explicit logout, different account via real callback, narrow private read');

    // Other tabs share cookies. Notification triggers a fresh scope check;
    // this exercises detection, not atomic server-side request binding.
    let viewRequests = 0;
    const countView = request => { if (new URL(request.url()).pathname.endsWith('/api/view_announcement')) viewRequests++; };
    page.on('request', countView);
    // An existing scoped announcement reader is a particularly important
    // route: opening it marks read. Do not reopen guild-local IDs on switch.
    await page.getByRole('link', { name: title, exact: true }).click();
    await visible(page.getByText(/Members at city 15/));
    const viewsBeforeSwitch = viewRequests;
    assert.equal(viewsBeforeSwitch, 1);
    const other = await page.context().newPage();
    try {
        await other.goto(new URL('/#/guild_select', page.url()).href);
        await visible(other.getByRole('heading', { name: 'Switch server', exact: true }));
        await other.getByRole('radio', { name: /Harbor Council/ }).check();
        await other.getByRole('button', { name: 'Switch server', exact: true }).click();
        await other.waitForURL('**/#/home');
        await visible(other.getByText('Harbor Council | Restricted', { exact: true }));
        await visible(page.getByText(/member access is not available/));
        assert.equal(await page.getByText(title, { exact: true }).isVisible(), false);
        assert.equal(viewRequests, viewsBeforeSwitch, 'old guild reader must not issue another view');
        assert.match(page.url(), /#\/announcements$/);
        await shot('scope-other-tab-narrow');
        // Restore officer home guild through the same real picker for full-lab continuation.
        await other.goto(new URL('/#/guild_select', other.url()).href);
        await other.getByRole('radio', { name: /Copper Coast/ }).check();
        await other.getByRole('button', { name: 'Switch server', exact: true }).click();
        await visible(page.getByText(title, { exact: true }));
        assert.equal(viewRequests, viewsBeforeSwitch);
        await api('unread_announcement',{ann_id:'101'}); // restore synthetic fixture baseline
        console.log('PASS other-tab scope notification, stale reader rejection and safe readback');
    } finally {
        page.off('request', countView);
        await other.close();
        await page.setViewportSize({ width: 1440, height: 900 });
    }
}
