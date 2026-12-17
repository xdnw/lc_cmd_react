import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sheetUrl = "https://docs.google.com/spreadsheets/d/LABTransferSheet123/edit#gid=0";
const chosenIds = [92001, 92002];
const sheetRecipientIds = [92001, 92003, 92002];

export async function checkBulkTransfer({ page, context, reset, go, visible, shot, api, touch }) {
    await reset("officer");
    const route = page.getByRole("link", { name: "Members & applicants", exact: true }).first();
    if (!await route.isVisible()) await page.getByRole("button", { name: "Internal Affairs", exact: true }).click();
    await route.click();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: touch, ...(touch ? { maxTouchPoints: 1 } : {}) });
    if (touch) await page.setViewportSize({ width: 390, height: 844 });
    const alder = page.getByRole("checkbox", { name: "Select Alder Reach", exact: true });
    const northglass = page.getByRole("checkbox", { name: "Select Northglass", exact: true });
    const meridian = page.getByRole("checkbox", { name: "Select Meridian Vale", exact: true });
    await alder.check();
    await northglass.check();
    assert.equal(await meridian.isChecked(), false);

    await page.getByRole("button", { name: "Actions for selected nations", exact: true }).click();
    const actions = page.getByRole("dialog", { name: "2 selected · Actions" });
    await actions.getByRole("button", { name: "Prepare transfer sheet", exact: true }).click();
    const prep = page.getByRole("dialog", { name: "Transfer sheet · 2 selected" });
    const download = prep.getByRole("button", { name: "Download TSV", exact: true });
    await visible(download);
    assert.equal(await download.isDisabled(), true);
    await prep.getByLabel("Money", { exact: true }).fill("2..5");
    assert.equal(await download.isDisabled(), true);
    await prep.getByLabel("Money", { exact: true }).fill("1500");
    await visible(prep.getByText("Total · 2 nations", { exact: true }));
    assert.equal(await download.isDisabled(), false);
    assert.equal(await prep.getByRole("button", { name: "Copy transfer rows" }).isDisabled(), false);
    await prep.getByRole("button", { name: "Copy transfer rows" }).click();
    await shot("bulk-transfer-preparation");
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    const tsv = await readFile(await file.path(), "utf8");
    assert.equal(file.suggestedFilename(), "transfer-sheet.tsv");
    assert.deepEqual(tsv.trim().split(/\r?\n/), ["nation\tmoney", ...chosenIds.map(id => "https://politicsandwar.com/nation/id=" + id + "\t1500")]);
    const requests = [];
    page.on("request", request => {
        const url = new URL(request.url());
        if (decodeURIComponent(url.pathname).endsWith("/sse/transfer bulk")) requests.push(Object.fromEntries(url.searchParams));
    });

    // Handoff opens the actual sheet command without executing, inventing a
    // sheet or implicitly intersecting it with the selected roster.
    await prep.getByRole("button", { name: "Review a Google sheet" }).click();
    const editor = page.getByRole("dialog", { name: "/transfer bulk", exact: true });
    const review = editor.getByRole("button", { name: "Review transfer", exact: false });
    await visible(review);
    assert.equal(await review.isDisabled(), true);
    assert.equal(requests.length, 0);
    const paste = text => editor.locator("[data-command-root]").evaluate((element, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, text);
    await paste("/transfer bulk sheet:" + sheetUrl + " force:true key:00000000-0000-0000-0000-000000000000");
    await visible(editor.locator("[data-command-paste-error]"));
    assert.equal(requests.length, 0);
    // The command adapter's remaining arguments and literal paste are still
    // usable; the source account is deliberately separate from the recipients.
    await paste("/transfer bulk sheet:" + sheetUrl + " bank_note:DEPOSIT nation_account:nation:92002");
    const sheet = editor.locator('[data-arg-name="sheet"] input').first();
    await visible(sheet);
    assert.equal(await sheet.inputValue(), sheetUrl);
    const before = await api("balance", { nation: "92002" });
    await review.click();
    const confirm = editor.getByRole("button", { name: "Confirm", exact: true });
    await visible(confirm);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].sheet, sheetUrl);
    assert.equal(requests[0].force, undefined);
    assert.equal(requests[0].key, undefined);
    assert.equal(requests[0].nations, undefined);
    assert.equal(requests[0].receiver, undefined);
    assert.match(requests[0].nation_account, /92002/);
    assert.deepEqual((await api("balance", { nation: "92002" })).total, before.total);
    await confirm.scrollIntoViewIfNeeded();
    await shot("bulk-transfer-review");
    // Literal option values can normalize asynchronously to their resolved
    // canonical keys. An earlier review becomes stale and must not execute.
    const stale = editor.getByText("Inputs changed. Run again.", { exact: true });
    await Promise.race([
        stale.waitFor({ state: "visible" }),
        editor.locator('button[data-label="Confirm"]:enabled').waitFor({ state: "visible" }),
    ]);
    if (await stale.isVisible()) {
        assert.equal(await confirm.isDisabled(), true);
        await editor.getByRole("button", { name: /Run again/ }).click();
        await confirm.click({ trial: true });
    }
    // Resolution can also commit between observing the enabled review and
    // clicking it. Only re-review if the request was never dispatched.
    const forceRequest = () => page.waitForRequest(request => {
        const url = new URL(request.url());
        return decodeURIComponent(url.pathname).endsWith("/sse/transfer bulk") && url.searchParams.get("force") === "true";
    });
    const issued = forceRequest();
    const staleAfterClick = stale.waitFor({ state: "visible" });
    await confirm.evaluate(button => { button.click(); button.click(); });
    const firstChoice = await Promise.race([issued.then(() => "issued"), staleAfterClick.then(() => "stale")]);
    if (firstChoice === "stale" && !requests.some(args => args.force === "true")) {
        assert.equal(await confirm.isDisabled(), true);
        await editor.getByRole("button", { name: /Run again/ }).click();
        await confirm.click({ trial: true });
        await confirm.evaluate(button => { button.click(); button.click(); });
        await issued;
    }
    const reviewCount = requests.filter(args => args.force !== "true").length;
    assert.ok(reviewCount >= 1 && reviewCount <= 3);
    const receipt = editor.getByText("transfer-results.csv", { exact: true });
    try { await visible(receipt); }
    catch (error) {
        console.log("Bulk command request count:", requests.length, "result:", (await editor.innerText()).slice(-2600));
        throw error;
    }
    assert.equal(requests.filter(args => args.force === "true").length, 1);
    assert.match(requests.at(-1).key, /^[0-9a-f-]{36}$/);
    const outcomes = editor.getByRole("region", { name: "Reported transfer outcomes" });
    assert.equal(await review.isVisible(), false, "completed receipt replaces the editable draft");
    assert.equal(await sheet.isVisible(), false);
    const reviewed = editor.getByText("Reviewed request", { exact: true });
    await reviewed.click();
    await visible(editor.getByRole("button", { name: "Copy reviewed command" }));
    assert.match(await reviewed.locator("..").innerText(), /LABTransferSheet123/);
    await reviewed.click();
    await editor.locator("[data-command-form-shell]").focus();
    await page.keyboard.press("Control+Enter");
    assert.equal(requests.filter(args => args.force === "true").length, 1);
    await visible(outcomes.getByText("Sent, held & routed requests", { exact: true }));
    await visible(outcomes.getByText("Money $2,250", { exact: true }));
    await visible(outcomes.getByText("~$2,250", { exact: true }));
    assert.equal(await outcomes.getByText("Northglass", { exact: true }).first().isVisible(), true);
    await visible(outcomes.getByText("Alder Reach", { exact: true }));
    await visible(outcomes.getByText("Meridian Vale", { exact: true }));
    await visible(outcomes.getByText("Insufficient funds", { exact: true }).first());
    await visible(outcomes.getByText("Incomplete route", { exact: true }));
    await visible(outcomes.getByText("Northglass", { exact: true }));
    await visible(outcomes.getByRole("button", { name: "1 Sent", exact: true }));
    await visible(outcomes.getByRole("button", { name: "1 Unconfirmed", exact: true }));
    await visible(outcomes.getByRole("button", { name: "1 Not sent", exact: true }));
    await outcomes.getByRole("button", { name: "Incomplete route", exact: true }).click();
    const detail = page.getByRole("dialog", { name: "Transfer to Northglass" });
    await visible(detail.getByText("SENT_TO_ALLIANCE_BANK", { exact: true }));
    await visible(detail.getByText("#deposit", { exact: true }));
    const rowRecords = detail.getByRole("link", { name: "View transactions" });
    assert.equal(await rowRecords.getAttribute("href"), "#/records?nation=92002&period=7");
    assert.equal(await rowRecords.getAttribute("target"), "_blank");
    await page.keyboard.press("Escape");
    const original = editor.getByText("Original transfer response", { exact: true });
    await visible(original);
    assert.equal(await original.locator("..").evaluate(el => el.open), false);
    await original.click();
    await visible(editor.getByText(/Total sent:/));
    await original.click();
    // The narrow default keeps all three priority cells visible before the
    // horizontal continuation to the response column.
    for (const amount of ["$750", "$50,000,000", "$1,500"]) {
        const target = outcomes.getByRole("button", { name: amount, exact: true });
        await visible(target);
        assert.equal(await target.evaluate(el => {
            const rect = el.getBoundingClientRect();
            const region = el.closest("section").getBoundingClientRect();
            return rect.left >= region.left - 1 && rect.right <= region.right + 1;
        }), true, "requested amount fits within the receipt");
    }
    const amountSort = outcomes.getByRole("button", { name: "Requested", exact: true });
    await amountSort.click();
    const sortedRows = async () => outcomes.locator("tbody tr").evaluateAll(rows => rows.map(row => row.innerText).filter(text => /Northglass|Alder Reach|Meridian Vale/.test(text)));
    const firstOrder = await sortedRows();
    const direction = await outcomes.locator("th").filter({ hasText: "Requested" }).getAttribute("aria-sort");
    assert.ok(direction === "ascending" || direction === "descending");
    const expected = direction === "ascending" ? ["Northglass", "Alder Reach", "Meridian Vale"] : ["Meridian Vale", "Alder Reach", "Northglass"];
    assert.deepEqual(firstOrder.map(text => expected.find(name => text.includes(name))), expected);
    await outcomes.getByRole("button", { name: "1 Not sent", exact: true }).click();
    assert.equal(await outcomes.getByText("Northglass", { exact: true }).count(), 0);
    await outcomes.getByRole("button", { name: "1 Not sent", exact: true }).click();
    assert.equal((await api("balance", { nation: "92002" })).total[0], before.total[0] - 1500);
    const [receiptFile] = await Promise.all([
        page.waitForEvent("download"),
        editor.locator('[data-key="transfer-results.csv"]').click(),
    ]);
    const csv = await readFile(await receiptFile.path(), "utf8");
    assert.deepEqual(csv.trim().split(/\r?\n/).slice(0, 3).map(line => Number(line.split("\t")[0].split("=")[1])), sheetRecipientIds);
    assert.match(csv, /92001[^\n]+SUCCESS/);
    assert.match(csv, /92003[^\n]+INSUFFICIENT_FUNDS/);
    assert.match(csv, /92002[^\n]+SENT_TO_ALLIANCE_BANK/);
    const sourceLink = editor.getByRole("link", { name: "Source account transactions" });
    assert.equal(await sourceLink.getAttribute("href"), "#/records?nation=92002&period=7");
    const [recordsPage] = await Promise.all([context.waitForEvent("page"), sourceLink.click()]);
    await recordsPage.waitForURL(/\/records\?nation=92002&period=7/);
    await visible(recordsPage.getByRole("heading", { name: "My transactions", exact: true }));
    await recordsPage.close();
    assert.equal(await receipt.isVisible(), true, "opening records preserves the receipt");
    await outcomes.scrollIntoViewIfNeeded();
    await shot("bulk-transfer-mixed-result");
    await editor.getByRole("button", { name: "Close", exact: true }).click();
    // The shared selection action picker remains open after the command result.
    // Return to the underlying roster before inspecting its retained selection.
    await actions.getByRole("button", { name: "Close", exact: true }).click();
    assert.equal(await alder.isChecked(), true);
    assert.equal(await northglass.isChecked(), true);
    assert.equal(await meridian.isChecked(), false);

    // Ordinary command/sheet entry is guarded independently of the roster.
    await go("/command/transfer%20bulk");
    await visible(page.getByRole("button", { name: "Review transfer", exact: false }));
    assert.equal(requests.length, reviewCount + 1);
    assert.equal(await page.locator('[data-arg-name="force"]').count(), 0);
    assert.equal(await page.locator('[data-arg-name="key"]').count(), 0);
    await shot("bulk-transfer-command-entry");
    // A longer mixed receipt through ordinary standalone command entry:
    // includes escrow, unknown/turn-change, failures and a genuine unmatched
    // validation detail. The original attachment remains the recovery source.
    const longSheet = page.locator('[data-arg-name="sheet"] input').first();
    await longSheet.fill("https://docs.google.com/spreadsheets/d/LABTransferLong123/edit#gid=0");
    await page.getByRole("button", { name: "Review transfer", exact: false }).click();
    const longConfirm = page.getByRole("button", { name: "Confirm", exact: true });
    await visible(longConfirm);
    await longConfirm.click();
    const longOutcomes = page.getByRole("region", { name: "Reported transfer outcomes" });
    await visible(longOutcomes.getByText("18 reported", { exact: true }));
    await visible(longOutcomes.getByRole("button", { name: "3 Held", exact: true }));
    await visible(longOutcomes.getByRole("button", { name: "7 Unconfirmed", exact: true }));
    await visible(longOutcomes.getByText("Recipient failed sheet validation", { exact: true }));
    await visible(longOutcomes.getByText("Nation #999999", { exact: true }));
    assert.equal(await page.getByText("Original transfer response", { exact: true }).locator("..").evaluate(el => el.open), false);
    await longOutcomes.getByRole("button", { name: "3 Held", exact: true }).click();
    await visible(longOutcomes.getByText("Northglass", { exact: true }));
    await visible(longOutcomes.getByText("Held (escrow)", { exact: true }).first());
    await longOutcomes.getByRole("button", { name: "3 Held", exact: true }).click();
    await longOutcomes.scrollIntoViewIfNeeded();
    await shot("bulk-transfer-long-result");
    // Another transfer starts blank and retains each earlier receipt and
    // unconfirmed decision, even when a later review is opened.
    await page.getByRole("button", { name: "Prepare another transfer", exact: true }).click();
    const active = () => page.locator("[data-command-form-shell]:visible");
    const activeSheet = () => active().locator('[data-arg-name="sheet"] input').first();
    await visible(activeSheet());
    assert.equal(await activeSheet().inputValue(), "");
    assert.equal(await active().getByRole("button", { name: "Review transfer", exact: true }).isDisabled(), true);
    const beforeUnknown = requests.length;
    await activeSheet().fill("https://docs.google.com/spreadsheets/d/LABTransferUnknown123/edit#gid=0");
    await active().getByRole("button", { name: "Review transfer", exact: true }).click();
    await active().getByRole("button", { name: "Confirm", exact: true }).click();
    await visible(active().getByRole("alert").filter({ hasText: "No response. Check for changes before retrying." }));
    assert.equal(await activeSheet().isVisible(), false);
    assert.equal(requests.length, beforeUnknown + 2);
    assert.equal(await active().getByRole("button", { name: "Confirm", exact: true }).count(), 0);
    await shot("bulk-transfer-unconfirmed");
    await active().getByRole("button", { name: "Prepare another transfer", exact: true }).click();
    await activeSheet().fill(sheetUrl);
    await active().getByRole("button", { name: "Review transfer", exact: true }).click();
    await visible(active().getByRole("button", { name: "Confirm", exact: true }));
    const history = page.getByLabel("Transfers", { exact: true });
    await history.selectOption("1");
    await visible(active().getByRole("alert").filter({ hasText: "No response. Check for changes before retrying." }));
    await history.selectOption("0");
    await visible(active().getByText("18 reported", { exact: true }));
    assert.equal(await active().getByText("transfer-results.csv", { exact: true }).isVisible(), true);
    assert.equal(requests.filter(args => args.force === "true").length, 3);
    await shot("bulk-transfer-receipt-history");
    console.log("PASS selected TSV + independent sheet review, exact server key, one confirmation, mixed receipt, scoped ledger link and deliberate recovery (" + (touch ? "touch" : "desktop") + ")");
}
