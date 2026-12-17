import assert from 'node:assert/strict';

export async function checkNation({ page, context, origin, visible, shot }) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    // Start in the normal signed-in shell. Select a nation in the existing
    // Multi Checker, then take the new direct link and return to that subject.
    const multi = page.getByRole('link', { name: 'Multi Checker', exact: true }).first();
    if (!await multi.isVisible()) await page.getByRole('button', { name: 'Internal Affairs', exact: true }).first().click();
    await multi.click();
    const checkOne = page.getByRole('link', { name: 'Check a nation', exact: true });
    await checkOne.click();
    const picker = page.getByRole('textbox', { name: 'Nation ID, name or P&W link' });
    await picker.fill('Meridian Vale');
    await page.getByRole('button', { name: 'Check', exact: true }).click();
    await visible(page.getByRole('link', { name: 'Meridian Vale', exact: true }));
    await page.getByRole('link', { name: 'Meridian Vale', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'Meridian Vale', exact: true }));
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await visible(page.getByRole('link', { name: 'Meridian Vale', exact: true }));
    // A separate direct lookup, using the same route and own-nation context.
    const entry = page.getByRole('link', { name: 'Nation lookup', exact: true }).first();
    if (!await entry.isVisible()) await page.getByRole('button', { name: 'Stats', exact: true }).first().click();
    await entry.click();
    await visible(page.getByRole('heading', { name: 'Nation lookup', exact: true }));
    await page.getByRole('link', { name: 'Your nation', exact: false }).click();
    await visible(page.getByRole('heading', { name: 'Northglass', exact: true }));
    await visible(page.getByRole('heading', { name: 'Military units' }));
    await visible(page.getByRole('heading', { name: 'Active wars / slots' }));
    await shot('nation-own-desktop');

    const lookup = page.getByRole('textbox', { name: 'Nation ID or P&W link' });
    await page.getByRole('button', { name: 'Find by name', exact: true }).click();
    const nameSearch = page.getByPlaceholder('Search...').first();
    await nameSearch.fill('Hearth Key');
    await page.getByRole('option').filter({ hasText: 'Hearth Key' }).first().click();
    await visible(page.getByRole('heading', { name: 'Hearth Key', exact: true }));
    await visible(page.getByText('Unaffiliated', { exact: true }));
    await visible(page.getByText('Beige', { exact: true }));
    assert.equal(await page.getByRole('link', { name: 'Open in P&W' }).getAttribute('href'),
        'https://politicsandwar.com/nation/id=92010');
    await shot('nation-beige-desktop');

    await page.getByRole('button', { name: 'Actions for Hearth Key' }).click();
    await shot('nation-actions-desktop');
    await page.getByRole('option', { name: /View nation report/ }).click();
    const command = page.getByRole('dialog', { name: '/who', exact: true });
    await visible(command);
    await command.getByRole('heading', { name: '/who', exact: true }).click();
    const [request] = await Promise.all([
        page.waitForRequest(r => new URL(r.url()).pathname.endsWith('/sse/who')),
        command.getByRole('button', { name: /^Run\b/ }).click(),
    ]);
    assert.equal(new URL(request.url()).searchParams.get('nationOrAlliances'), 'nation:92010');
    await visible(command.getByText('Hearth Key', { exact: true }).last());
    await shot('nation-report');
    await command.getByRole('button', { name: 'Close', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'Hearth Key', exact: true }));

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'Northglass', exact: true }));
    await page.getByRole('link', { name: 'Copper Coast', exact: true }).click();
    await visible(page.getByRole('heading', { name: 'Copper Coast', exact: true }));
    await page.goBack();
    await visible(page.getByRole('heading', { name: 'Northglass', exact: true }));

    await page.setViewportSize({ width: 390, height: 844 });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await lookup.fill('https://politicsandwar.com/nation/id=92010');
    await page.getByRole('button', { name: 'Open', exact: true }).tap();
    await visible(page.getByRole('heading', { name: 'Hearth Key', exact: true }));
    await shot('nation-narrow');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    // Public lookup: fresh anonymous browser state, never a live backend.
    await context.clearCookies();
    await page.goto(origin + '/#/nation/92001');
    await page.reload();
    await visible(page.getByRole('heading', { name: 'Alder Reach', exact: true }));
    assert.equal(await page.getByRole('option', { name: /View nation report/ }).count(), 0);
    await shot('nation-public-narrow');
    await lookup.fill('AA:91001');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await visible(page.getByRole('alert').filter({ hasText: 'Enter a nation ID or nation link.' }));
    await lookup.fill('999999999');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await visible(page.getByText('No nation found for #999999999.', { exact: true }));
    // Sign in for tools without replacing the inspected subject with the acting nation.
    await lookup.fill('92001');
    await page.getByRole('button', { name: 'Open', exact: true }).tap();
    await visible(page.getByRole('heading', { name: 'Alder Reach', exact: true }));
    await page.getByRole('link', { name: 'Sign in for nation tools', exact: true }).tap();
    await visible(page.getByText('Continue to Nation lookup', { exact: true }));
    await page.getByRole('button', { name: 'Copy /web to clipboard' }).tap();
    await page.goto(origin + '/#/login/00000000-0000-4000-8000-000000000002?guild=900000000000000101');
    await page.waitForURL('**/#/nation/92001');
    await visible(page.getByRole('heading', { name: 'Alder Reach', exact: true }));
    await page.getByRole('button', { name: 'Actions for Alder Reach' }).tap();
    await shot('nation-actions-narrow');
    await page.getByRole('option', { name: /View nation report/ }).tap();
    const resumed = page.getByRole('dialog', { name: '/who', exact: true });
    await visible(resumed);
    // Dismiss the focused argument's autocomplete just as on desktop.
    await resumed.getByRole('heading', { name: '/who', exact: true }).tap();
    const [resumedRequest] = await Promise.all([
        page.waitForRequest(r => new URL(r.url()).pathname.endsWith('/sse/who')),
        resumed.getByRole('button', { name: /^Run\b/ }).tap(),
    ]);
    assert.equal(new URL(resumedRequest.url()).searchParams.get('nationOrAlliances'), 'nation:92001');
    await visible(resumed.getByText('Alder Reach', { exact: true }).last());
    await resumed.getByRole('button', { name: 'Close', exact: true }).tap();
    await visible(page.getByRole('heading', { name: 'Alder Reach', exact: true }));
    await shot('nation-sign-in-return-narrow');
    console.log('PASS nation detail: normal entry, own and external identity, exact bound /who, alliance and back, narrow, public missing/invalid and sign-in return');
}
