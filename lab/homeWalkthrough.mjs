import assert from 'node:assert/strict';

export async function checkHome({ page, origin, reset, visible, shot }) {
    // Exercise both the fine-pointer desktop rail and real touch hit areas.
    const inputEmulation = await page.context().newCDPSession(page);
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const catalog = page.locator('main').getByRole('heading', { name: 'Locutus', exact: true });
    const tool = name => page.locator('main').getByRole('link', { name: new RegExp('^' + name) });
    const assertFit = async () => {
        await visible(catalog);
        await page.waitForFunction(() => {
            const header = document.querySelector('header');
            return document.querySelector('main h1')?.textContent === 'Locutus'
                && header && document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
                && header.scrollWidth <= header.clientWidth + 1;
        }, null, { timeout: 10000 });
    };
    // A fresh context, with no synthetic account selected, opens the actual root URL.
    await page.goto(origin + '/');
    await visible(catalog);
    assert.match(page.url(), /#\/home$/);
    await visible(page.getByRole('link', { name: 'Sign in', exact: true }));
    assert.equal(await page.getByText('Sign in to access web features').count(), 0);
    assert.equal(await page.getByRole('navigation', { name: 'Section routes' }).count(), 0);
    const destinations = [
        ['Alliances', /#\/alliances$/],
        ['Alliance Conflicts', /\/conflicts$/],
        ['Raid targets', /#\/raid$/],
        ['Treaty History', /^https:\/\/treaty\.locutus\.link\/?$/],
        ['Tables', /#\/custom_table$/],
        ['Charts', /#\/edit_graph$/],
        ['Rankings', /#\/edit_ranking$/],
        ['Multi Checker', /#\/multi-patterns\/?$/],
        ['Command Browser', /#\/commands$/],
        ['Status', /#\/status$/],
    ];
    for (const [name, href] of destinations) {
        await visible(tool(name));
        assert.match(await tool(name).getAttribute('href'), href);
    }
    await shot('home-public-desktop');
    const search = page.getByRole('searchbox', { name: 'Find a tool or command' });
    await search.fill('treaties');
    await visible(tool('Treaty History'));
    assert.equal(await tool('Raid targets').count(), 0);
    await search.fill('war targets');
    await visible(tool('War targets'));
    assert.match(await tool('War targets').getAttribute('href'), /#\/war$/);
    await search.fill('damage finder');
    await visible(tool('Damage targets'));
    assert.match(await tool('Damage targets').getAttribute('href'), /#\/damage$/);
    await search.fill('raid finder');
    await visible(tool('Raid targets'));
    await search.fill('infrastructure cost');
    const command = page.getByRole('button', { name: '/infra cost', exact: true });
    await visible(command);
    await shot('home-command-discovery');
    await command.click();
    const commandDialog = page.getByRole('dialog', { name: '/infra cost', exact: true });
    await visible(commandDialog);
    assert.match(page.url(), /#\/home$/);
    await commandDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await commandDialog.waitFor({ state: 'hidden' });
    assert.equal(await search.inputValue(), 'infrastructure cost');
    await page.getByRole('button', { name: 'Clear search' }).click();

    await tool('Raid targets').click();
    await visible(page.getByText(/Choose acting nation/i));
    const desktopRail = page.getByRole('navigation', { name: 'Primary navigation' });
    await visible(desktopRail.getByRole('link', { name: 'Blitz Planner', exact: true }));
    const memberGroup = desktopRail.getByRole('button', { name: 'Member', exact: true });
    const memberOverview = desktopRail.getByRole('link', { name: 'Member Overview', exact: true });
    await visible(memberOverview);
    assert.ok(await memberOverview.evaluate(element => element.getBoundingClientRect().height <= 28));
    await memberGroup.click();
    await memberOverview.waitFor({ state: 'hidden' });
    await memberGroup.click();
    await visible(memberOverview);
    await page.getByRole('navigation', { name: 'Section routes' }).waitFor({ state: 'hidden' });
    await shot('home-raid-desktop');
    // At laptop/tablet widths, primary navigation is in the frame rather than
    // reserving a large part of the comparison surface.
    await page.setViewportSize({width: 1024, height: 768});
    await desktopRail.waitFor({state:'hidden'});
    const mediumTools = page.getByRole('button', {name:'Browse tools'});
    await visible(mediumTools);
    const mediumTabs = page.getByRole('navigation', {name:'Section routes'});
    await visible(mediumTabs.getByRole('link', {name:'Raid targets', exact:true}));
    await shot('shell-raid-medium');
    await mediumTools.click();
    const mediumDrawer = page.getByRole('dialog', {name:'Navigation'});
    const commands = mediumDrawer.getByRole('link', {name:'Command Browser', exact:true});
    await visible(commands);
    await commands.click();
    await mediumDrawer.waitFor({state:'hidden'});
    await page.waitForURL('**/#/commands');
    await visible(page.getByLabel('Command list search'));
    await visible(page.getByRole('listbox', {name:'Commands'}).getByRole('option').first());
    await shot('shell-commands-medium');
    await page.goBack();
    await page.waitForURL('**/#/raid');
    await page.setViewportSize({width:1440,height:900});
    await visible(desktopRail);
    await page.goBack();
    await visible(catalog);
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await visible(page.getByRole('button', { name: 'Sign in with Discord' }));
    await page.goBack();
    await visible(catalog);

    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.setViewportSize({width: 390, height: 844});
    await assertFit();
    await shot('home-public-phone');
    await search.fill('loot');
    await visible(tool('Raid targets'));
    await shot('home-phone-search');
    await page.getByRole('button', { name: 'Clear search' }).tap();
    await page.getByRole('button', { name: 'Browse tools' }).tap();
    await visible(page.getByRole('navigation', { name: 'Primary navigation' }));
    const drawer = page.getByRole('dialog', { name: 'Navigation' });
    await drawer.getByRole('button', { name: 'Member', exact: true }).tap();
    const touchMemberOverview = drawer.getByRole('link', { name: 'Member Overview', exact: true });
    await visible(touchMemberOverview);
    assert.ok(await touchMemberOverview.evaluate(element => element.getBoundingClientRect().height >= 40));
    await drawer.getByRole('button', { name: 'Member', exact: true }).tap();
    await drawer.getByRole('button', { name: 'War', exact: true }).tap();
    await visible(drawer.getByRole('link', { name: 'Blitz Planner', exact: true }));
    await shot('home-phone-navigation');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Navigation' }).waitFor({ state: 'hidden' });
    assert.ok(await page.getByRole('button', { name: 'Browse tools' }).evaluate(element => document.activeElement === element));

    // A tool reached through the drawer can sit at the far end of the phone's
    // horizontal section links. Keep the selected activity in sight.
    await page.getByRole('button', { name: 'Browse tools' }).tap();
    await drawer.getByRole('link', { name: 'Spy targets', exact: true }).tap();
    await page.getByRole('navigation', { name: 'Section routes' }).getByRole('link', { name: 'Spy targets', exact: true }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
        const section = document.querySelector('nav[aria-label="Section routes"]');
        const active = section?.querySelector('[aria-current="page"]');
        if (active?.textContent?.trim() !== 'Spy targets' || !section?.parentElement) return false;
        const viewport = section.parentElement.getBoundingClientRect();
        const tab = active.getBoundingClientRect();
        return tab.left >= viewport.left - 1 && tab.right <= viewport.right + 1;
    }, null, { timeout: 5000 });
    await shot('home-phone-section-current');
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Home', exact: true }).tap();
    await visible(catalog);
    await page.setViewportSize({width: 320, height: 740});
    await assertFit();
    await shot('home-public-small-phone');

    await reset('member');
    await visible(catalog);
    assert.equal(await page.getByRole('link', { name: 'Sign in', exact: true }).count(), 0);
    await assertFit();
    await shot('home-member-small-phone');
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.setViewportSize({width: 1440, height: 900});
    await assertFit();
    await shot('home-member-desktop');
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.setViewportSize({width: 390, height: 844});
    await tool('Raid targets').tap();
    await visible(page.getByRole('heading', { name: 'Raid targets' }));
    const raidResult = page.getByRole('button', { name: /^Show details for / }).first();
    await visible(raidResult);
    await visible(page.getByText('Net estimate', { exact: true }).first());
    await visible(page.getByRole('navigation', { name: 'Section routes' }).getByRole('link', { name: 'Blitz Planner', exact: true }));
    await shot('home-raid-continuation');
    const guildContext = page.getByRole('button', {name:/Copper Coast \| Alliance/});
    await guildContext.tap();
    const scopeMenu = page.getByRole('menu').filter({hasText:'Registered alliances'});
    await visible(scopeMenu.getByText('Copper Coast (91001)', {exact:true}));
    await visible(scopeMenu.getByRole('menuitem',{name:'Switch server',exact:true}));
    await visible(scopeMenu.getByRole('menuitem',{name:'Manage linked account',exact:true}));
    // Capture the settled overlay rather than the opening fade.
    await page.waitForFunction(() => [...document.querySelectorAll('[role="menu"]')].some(menu =>
        menu.textContent?.includes("Registered alliances") && getComputedStyle(menu).opacity === "1"
        && menu.getBoundingClientRect().height > 0));
    await shot('shell-guild-scope-phone');
    await page.keyboard.press('Escape');
    await scopeMenu.waitFor({state:'hidden'});
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Home', exact: true }).tap();
    await visible(catalog);
    // The signed-in finder has the same usable working canvas at intermediate
    // widths; the scoped context remains available while the rail is hidden.
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.setViewportSize({width:1024,height:768});
    await tool('Raid targets').click();
    await visible(page.getByRole('heading', {name:'Raid targets'}));
    await visible(page.getByRole('button', {name:/Copper Coast \| Alliance/}));
    await visible(page.getByRole('button', {name:/^Show details for /}).first());
    await shot('shell-member-raid-medium');
    const globalTools = page.getByRole('button', {name:'Browse tools'});
    await globalTools.click();
    const globalDrawer = page.getByRole('dialog', {name:'Navigation'});
    const memberLink = globalDrawer.getByRole('link', {name:'Member Overview',exact:true});
    if (!await memberLink.isVisible()) await globalDrawer.getByRole('button', {name:'Member',exact:true}).click();
    await memberLink.click();
    await page.waitForURL('**/#/guild_member');
    await visible(page.locator('main').getByText(/2\s+Active Wars/));
    await shot('shell-member-medium');

    await reset('officer');
    await page.setViewportSize({width:1440,height:900});
    await visible(catalog);
    await search.fill('grant requests');
    await visible(tool('Grant requests'));
    assert.match(await tool('Grant requests').getAttribute('href'), /#\/grant_requests$/);
    await shot('home-officer-grant-search');
    await tool('Grant requests').click();
    await visible(page.getByRole('heading',{name:'Grant requests',exact:true}));
    const grantDetail = page.getByRole('button',{name:'Show details for 63',exact:true});
    await visible(grantDetail);
    await grantDetail.click();
    await page.getByRole('region',{name:'Grant request #63',exact:true}).getByRole('link',{name:'Transactions',exact:true}).click();
    await visible(page.getByRole('heading',{name:'Transactions',exact:true}));
    assert.equal(await page.getByRole('navigation',{name:'Breadcrumb'}).locator('[aria-current=page]').textContent(),'Transactions');
    await page.getByRole('navigation',{name:'Breadcrumb'}).getByRole('link',{name:'Home',exact:true}).click();
    await visible(catalog);
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.setViewportSize({width:390,height:844});
    await search.fill('tax history');
    await visible(tool('Taxes over time'));
    assert.match(await tool('Taxes over time').getAttribute('href'), /#\/tax_expenses\/by_time$/);
    await shot('home-officer-tax-search-phone');
    await tool('Taxes over time').tap();
    await visible(page.getByRole('slider',{name:'Plot time point'}));
    await page.getByRole('navigation',{name:'Breadcrumb'}).getByRole('link',{name:'Home',exact:true}).tap();
    await visible(catalog);
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.setViewportSize({width:1440,height:900});
    await search.fill('guild settings');
    await visible(tool('Server Settings'));
    await tool('Server Settings').click();
    await visible(page.getByRole('heading',{name:'Server Settings',exact:true}));
    const settingsNav = page.getByRole('navigation',{name:'Setting categories'});
    await visible(settingsNav);
    await visible(globalTools);
    await shot('shell-settings-desktop');
    await globalTools.click();
    await visible(globalDrawer.getByRole('link',{name:'Command Browser',exact:true}));
    await page.keyboard.press('Escape');
    await globalDrawer.waitFor({state:'hidden'});
    await page.setViewportSize({width:900,height:768});
    await settingsNav.waitFor({state:'hidden'});
    const localTools = page.getByRole('button',{name:/^Categories(?::|$)/});
    await visible(localTools);
    await shot('shell-settings-medium');
    await inputEmulation.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await page.setViewportSize({width:390,height:844});
    await shot('shell-settings-phone');
    await localTools.tap();
    const localDrawer = page.getByRole('dialog',{name:'Categories',exact:true});
    await visible(localDrawer.getByRole('navigation',{name:'Setting categories'}));
    await shot('shell-settings-phone-navigation');
    await page.keyboard.press('Escape');
    await localDrawer.waitFor({state:'hidden'});
    assert.ok(await localTools.evaluate(element => document.activeElement === element));
    await localTools.tap();
    await localDrawer.getByRole('button',{name:/^War alerts/i}).tap();
    await localDrawer.waitFor({state:'hidden'});
    // Opening the global navigation on this same custom-sidebar page is a
    // separate action: no mode switch, no discarded settings route.
    await globalTools.tap();
    await visible(globalDrawer.getByRole('link',{name:'Command Browser',exact:true}));
    await globalDrawer.getByRole('link',{name:'Command Browser',exact:true}).tap();
    await page.waitForURL('**/#/commands');
    await visible(page.getByLabel('Command list search'));
    await shot('shell-commands-phone');
    console.log('PASS public/signed-in Home, cross-section navigation, full-width finder/member/command use, custom settings navigation and narrow return');
}
