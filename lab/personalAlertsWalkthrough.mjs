import assert from "node:assert/strict";

export async function checkPersonalAlerts({ page, visible, shot }) {
    // Member Overview has been reached from ordinary app navigation.
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const activate = locator => touch ? locator.tap() : locator.click();
    const requests = [];
    const record = request => {
        const url = new URL(request.url());
        if (decodeURIComponent(url.pathname).includes("/sse/alerts ")) requests.push(url);
    };
    page.on("request", record);
    try {
        const opponent = page.getByRole("button", { name: "Select war with Iron Shoals" });
        await activate(opponent);
        await shot("personal-alerts-entry");
        await activate(page.getByRole("button", { name: "Login watch", exact: true }));
        const watch = page.getByRole("dialog", { name: "Login watch · Iron Shoals" });
        await visible(watch);
        const override = watch.getByRole("checkbox", { name: "Allow watch without an active war" });
        assert.equal(await override.isChecked(), false);
        assert.equal(requests.length, 0);
        await shot("personal-alerts-login-desktop");
        await activate(watch.getByRole("button", { name: "Watch login", exact: true }));
        await visible(watch.getByText(/You will be notified when Iron Shoals logs in/));
        assert.equal(requests.length, 1);
        assert.equal(requests[0].searchParams.get("target"), "https://politicsandwar.com/nation/id=92007");
        assert.notEqual(requests[0].searchParams.get("doNotRequireWar"), "true");
        await shot("personal-alerts-login-result");
        await activate(watch.getByRole("button", { name: "Close", exact: true }));
        assert.equal(await opponent.getAttribute("aria-pressed"), "true");

        const manage = page.getByRole("button", { name: "Beige reminders", exact: true });
        await activate(manage);
        const list = page.getByRole("dialog", { name: "My beige reminders" });
        await visible(list.getByText("2 reminders", { exact: true }));
        await visible(list.getByRole("link", { name: "Hearth Key", exact: true }));
        await visible(list.getByRole("link", { name: "Cinder Key", exact: true }));
        assert.equal(requests.length, 2);
        assert.equal(requests[1].search, "");
        await shot("personal-alerts-beige-desktop");
        await activate(list.getByRole("button", { name: "Remove Hearth Key reminder" }));
        await visible(list.getByRole("button", { name: "Confirm removal of Hearth Key reminder" }));
        assert.equal(requests.length, 2);
        await activate(list.getByRole("button", { name: "Cancel", exact: true }));
        await activate(list.getByRole("button", { name: "Close", exact: true }));

        await page.setViewportSize({ width: 390, height: 844 });
        await activate(manage);
        await visible(list.getByText("2 reminders", { exact: true }));
        await activate(list.getByRole("button", { name: "Remove Cinder Key reminder" }));
        await shot("personal-alerts-beige-confirm-narrow");
        await activate(list.getByRole("button", { name: "Confirm removal of Cinder Key reminder" }));
        await visible(list.getByText("1 reminder", { exact: true }));
        await visible(list.getByRole("link", { name: "Hearth Key", exact: true }));
        assert.equal(await list.getByRole("button", { name: "Remove Cinder Key reminder" }).count(), 0);
        const removals = requests.filter(url => decodeURIComponent(url.pathname).endsWith("removebeigereminder"));
        assert.equal(removals.length, 1);
        assert.equal(removals[0].searchParams.get("nationsToRemove"), "https://politicsandwar.com/nation/id=92016");
        await visible(list.getByText(/Removed reminder for/));
        assert.equal(await list.getByRole("link", { name: "Cinder Key", exact: true }).getAttribute("href"), "https://politicsandwar.com/nation/id=92016");
        await shot("personal-alerts-beige-result-narrow");
        await activate(list.getByRole("button", { name: "Remove Hearth Key reminder" }));
        await activate(list.getByRole("button", { name: "Confirm removal of Hearth Key reminder" }));
        await visible(list.getByText("No beige reminders set.", { exact: true }));
        const beforePreferences = requests.length;
        await activate(list.getByText("Automatic beige alerts", { exact: true }));
        await visible(list.getByText(/No alerts clears all saved beige reminders/));
        await activate(list.getByRole("button", { name: "Test alerts", exact: true }));
        const test = page.getByRole("dialog", { name: "/alerts beige test_auto", exact: true });
        await visible(test);
        assert.equal(requests.length, beforePreferences, "Opening an automatic-alert command does not execute it");
        await activate(test.getByRole("button", { name: "Close", exact: true }));

        const other = page.getByRole("button", { name: "Select war with Stillwater" });
        await activate(other);
        await activate(page.getByRole("button", { name: "Login watch", exact: true }));
        const otherWatch = page.getByRole("dialog", { name: "Login watch · Stillwater" });
        await visible(otherWatch);
        await activate(otherWatch.getByRole("checkbox", { name: "Allow watch without an active war" }));
        await shot("personal-alerts-login-override-narrow");
        await activate(otherWatch.getByRole("button", { name: "Watch login", exact: true }));
        await visible(otherWatch.getByText(/You will be notified when Stillwater logs in/));
        const login = requests.filter(url => decodeURIComponent(url.pathname).endsWith("/alerts login"));
        assert.equal(login.length, 2);
        assert.equal(login[1].searchParams.get("target"), "https://politicsandwar.com/nation/id=92004");
        assert.equal(login[1].searchParams.get("doNotRequireWar"), "true");
        await activate(otherWatch.getByRole("button", { name: "Close", exact: true }));
        assert.equal(await other.getAttribute("aria-pressed"), "true");
        await activate(opponent);
        await page.setViewportSize({ width: 1440, height: 900 });
        console.log("PASS actual-shape own reminder list, cancelled and exact deliberate removal/readback, empty list, selected opponent login with default and deliberate override, narrow return");
    } finally {
        page.off("request", record);
    }
}
