import assert from "node:assert/strict";
import { pack, unpack } from "msgpackr";

// Expand only the isolated, already authorized fixture response. A normal
// bank lifecycle continues to use its original transaction history.
function comparisonRows(table) {
    const [headers, ...seed] = table.cells;
    const position = key => headers.indexOf(key);
    const money = position("MONEY"), munitions = position("MUNITIONS");
    const rows = Array.from({ length: 160 }, (_, i) => {
        const row = [...seed[i % seed.length]];
        row[0] = 98000 + i;
        row[2] = new Date(Date.UTC(2026, 11, 16, 12, 0) - i * 3_600_000).toISOString().slice(0, 19).replace("T", " ");
        // Alternating signed values and exact quantities; source note tags
        // remain independent of sender/receiver direction.
        row[money] = [12_345_678.125, -234_567, 0, 11000][i % 4];
        row[munitions] = [1234567.125, -125000, 0, 2031.5][i % 4];
        if (i % 7 === 0) {
            row[3] = "92002"; row[4] = 1; row[5] = "92001"; row[6] = 1;
        }
        return row;
    });
    return { ...table, cells: [headers, ...rows, ...seed] };
}

export async function checkRecords({ page, reset, visible, shot, touch, origin }) {
    await page.setViewportSize(touch ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.route(origin + "/api/query", async route => {
        const queries = JSON.parse(new URLSearchParams(route.request().postData() ?? "").get("queries") ?? "[]");
        if (!queries.some(pair => pair[0] === "records")) return route.continue();
        const response = await route.fetch();
        const body = unpack(await response.body());
        queries.forEach((pair, index) => {
            if (pair[0] === "records" && body.results[index]?.cells?.length > 1) {
                body.results[index] = comparisonRows(body.results[index]);
            }
        });
        await route.fulfill({ response, body: pack(body) });
    });
    await reset("member");
    const entry = page.getByRole("link", { name: "Member Overview", exact: true }).first();
    if (!await entry.isVisible()) {
        const browse = page.getByRole("button", { name: "Browse tools" });
        if (await browse.isVisible()) await browse.click();
        if (!await entry.isVisible()) await page.getByRole("button", {name:"Member", exact:true}).click();
    }
    await entry.click();
    await page.getByRole("link", { name: "My bank", exact: true }).click();
    await page.getByRole("link", { name: /transaction records/i }).click();
    await visible(page.getByText("163 records", { exact: true }));
    const ledger = page.getByRole("table");
    await visible(ledger.getByRole("button", {name:"Money", exact:true}));
    const metrics = async amount => ledger.evaluate((table, amount) => {
        const headers = [...table.tHead.rows[0].cells];
        const rect = table.parentElement.getBoundingClientRect();
        const measured = ["Party", "Direction", "Date (UTC)", amount].map(label => {
            const header = headers.find(cell => cell.querySelector("button")?.title === label);
            const box = header?.getBoundingClientRect();
            return { label, width: box?.width, x: box?.x, right: box?.right, visible: !!box && box.x >= rect.x-1 && box.right <= rect.right+1 };
        });
        const rows = [...table.tBodies[0].rows].filter(row => row.getBoundingClientRect().height > 4 && row.getBoundingClientRect().bottom <= innerHeight);
        return { width: rect.width, y:rect.y, measured, rows: rows.length, horizontalPageOverflow: document.documentElement.scrollWidth > innerWidth };
    }, amount);
    await visible(ledger.getByRole("button", {name:/Show details for/}));
    const first = await metrics("Money");
    console.log("Initial transaction comparison", first);
    assert.ok(first.measured.every(c => c.visible), "Party, direction, UTC date and money must fit initially");
    assert.equal(first.horizontalPageOverflow, false);
    await shot("records-comparison");
    // Resource choice is a filter AND a directly comparable amount, even for
    // a resource absent in the original desktop defaults.
    await page.getByRole("combobox", { name: "Resource" }).selectOption("MUNITIONS");
    await visible(ledger.locator('button[title="Munitions"]'));
    await visible(ledger.getByRole("button", {name:/Show details for/}));
    const chosen = await metrics("Munitions");
    console.log("Chosen resource comparison", chosen);
    assert.ok(chosen.measured.every(c => c.visible), "Chosen amount must be alongside party, direction and date");
    await shot("records-selected-resource");
    // Numeric sort and a direct exact-value inspection.
    const amountHeader = ledger.locator('button[title="Munitions"]');
    await amountHeader.click();
    const descending = ledger.locator('th[aria-sort="descending"]:has(button[title="Munitions"])');
    await visible(descending);
    const exact = ledger.getByRole("button", {name: touch ? "1.235M" : "1,234,567.125", exact:true}).first();
    await visible(exact);
    await exact.click();
    await visible(page.getByRole("button", { name: "Copy value", exact: true }));
    await shot("records-exact-amount");
    await page.keyboard.press("Escape");
    await amountHeader.click();
    await visible(ledger.getByRole("button", {name:"-125,000", exact:true}));
    const filters = page.getByRole("button", {name:"Filters",exact:true});
    if (await filters.isVisible()) await filters.click();
    await page.getByRole("combobox", {name:"Direction"}).selectOption("incoming");
    await page.getByRole("combobox", {name:"Note tag"}).selectOption("grant");
    await visible(page.getByText(/of 163 records/));
    await visible(ledger.getByRole("button", {name:/Show details for/}));
    await shot("records-filters");
    await ledger.getByRole("button", {name:/Show details for/}).first().click();
    await visible(page.getByRole("button", {name:"Copy raw record"}));
    await shot("records-detail");
    await ledger.getByRole("button", {name:/Hide details for/}).first().click();
    await page.getByRole("button", {name:"Clear filters"}).click();
    await visible(page.getByText("163 records",{exact:true}));
    await page.getByRole("button", {name:"Export", exact:true}).click();
    await visible(page.getByRole("menuitem", {name:"Download raw records (JSON)"}));
    await page.keyboard.press("Escape");
    await page.getByRole("link", {name:"My bank",exact:true}).click();
    await visible(page.getByRole("link",{name:/transaction records/i}));
    console.log("PASS transactions from bank, narrow comparison, selected amount, exact detail, tag/direction filtering and return");
}
