import assert from 'node:assert/strict';

// Ordinary alliance entry; the real Created field is backed by the lab alliance
// table response. The two runs use actual mouse/keyboard and a coarse-touch
// context respectively (no hosted fallback).
export async function checkInspection({ page, context, origin, shot, touch }) {
    if (touch) await page.setViewportSize({ width: 390, height: 650 });
    await page.getByRole('link', { name: 'Your alliance: Copper Coast', exact: true }).click();
    const heading = page.getByRole('heading', { name: 'Copper Coast', exact: true });
    await heading.waitFor();
    const trigger = page.getByRole('button', { name: /inspect exact time/ });
    const popup = page.getByRole('dialog', { name: 'Exact time', exact: true });
    const copy = popup.getByRole('button', { name: 'Copy timestamp', exact: true });
    const token = 'timestamp:' + Date.UTC(2022, 3, 1);
    await trigger.scrollIntoViewIfNeeded();
    await shot(touch ? 'timestamp-narrow-closed' : 'timestamp-desktop-closed');
    const activate = locator => touch ? locator.tap() : locator.click();

    if (!touch) {
        await trigger.hover();
        await page.getByRole('tooltip').filter({ hasText: /2022/ }).waitFor();
        assert.equal(await popup.count(), 0, 'hover must not open interactive inspection');
        await trigger.focus();
        assert.equal(await popup.count(), 0, 'focus alone must not open inspection');
        await page.keyboard.press('Enter');
        await popup.waitFor();
        await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'dialog');
        await page.keyboard.press('Escape');
        await popup.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.endsWith('inspect exact time'));
    }

    await activate(trigger);
    await popup.waitFor();
    await popup.getByText(token, { exact: true }).waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    const bounds = await popup.boundingBox();
    const anchor = await trigger.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(bounds && anchor);
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1,
        'inspection stays within viewport');
    assert.ok(Math.min(Math.abs(bounds.y - anchor.y - anchor.height), Math.abs(anchor.y - bounds.y - bounds.height)) < 16,
        'inspection is adjacent to its actual trigger');
    await copy.locator('svg.lucide').waitFor();
    await shot(touch ? 'timestamp-narrow-open' : 'timestamp-desktop-open');

    if (!touch) {
        // Keep the same subject open while reducing space below it. Popper
        // must flip instead of covering/clipping the value offscreen.
        await page.setViewportSize({ width: viewport.width, height: Math.ceil(anchor.y + anchor.height + 20) });
        await page.waitForFunction(() => {
            const panel = document.querySelector('[role="dialog"][data-side="top"]');
            const rect = panel?.getBoundingClientRect();
            return !!rect && rect.top >= 0 && rect.bottom <= innerHeight;
        });
        await popup.getByText(token, { exact: true }).waitFor();
        await shot('timestamp-desktop-flipped');
        await page.setViewportSize(viewport);
        await page.waitForFunction(() => document.querySelector('[role="dialog"][data-side="bottom"]') !== null);
    }

    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    if (!touch) {
        await page.keyboard.press('Tab');
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Copy timestamp');
        // Focus help comes from the common tooltip, not from the inspection.
        await page.getByRole('tooltip').filter({ hasText: 'Copy timestamp' }).waitFor();
        await page.keyboard.press('Enter');
    } else {
        await copy.tap();
    }
    await popup.getByRole('status').filter({ hasText: 'Copied' }).waitFor({ state:'attached' });
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), token);
    await copy.locator('svg.lucide-check').waitFor();
    await shot(touch ? 'timestamp-narrow-copied' : 'timestamp-desktop-copied');

    await activate(trigger);
    await popup.waitFor({ state: 'hidden' });
    await activate(trigger);
    await popup.waitFor();
    await activate(heading);
    await popup.waitFor({ state: 'hidden' });
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');

    // Another ordinary action remains available and retains alliance identity.
    await activate(page.getByRole('button', { name: 'Inspect alliance', exact: true }));
    const details = page.getByRole('dialog', { name: 'Alliance information', exact: true });
    await details.waitFor();
    await details.getByText('Copper Coast', { exact: true }).first().waitFor();
    await activate(details.getByRole('button', { name:'Close', exact:true }).last());
    await details.waitFor({ state: 'hidden' });
    await trigger.waitFor();
    console.log('PASS timestamp ' + (touch ? 'touch' : 'pointer/keyboard') + ': ordinary entry, anchored exact value, clipboard, dismissal and alliance continuation');
}
