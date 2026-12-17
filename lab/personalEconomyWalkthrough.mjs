import assert from "node:assert/strict";

export async function checkPersonalEconomy({ page, reset, visible, shot, touch }) {
    const requests = [];
    page.on("request", request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/sse/")) requests.push({
            command: decodeURIComponent(url.pathname.slice(5)).replaceAll("/", " "),
            args: Object.fromEntries(url.searchParams),
        });
    });
    const own = value => ["92001", "nation:92001", "https://politicsandwar.com/nation/id=92001"].includes(value);
    const officerOwn = value => ["92002", "nation:92002", "https://politicsandwar.com/nation/id=92002"].includes(value);
    const click = locator => touch ? locator.tap() : locator.click();
    const dialog = () => page.getByRole("dialog").last();
    const openMember = async () => {
        const tools = page.getByRole("button", { name: "Browse tools" });
        if (await tools.isVisible()) await click(tools);
        const entry = page.getByRole("link", { name: "Member Overview", exact: true }).first();
        if (!(await entry.isVisible())) await click(page.getByRole("button", { name: "Member", exact: true }));
        await click(entry);
        await visible(page.getByRole("region", { name: "Member overview" }));
    };
    const open = async label => {
        await click(page.getByRole("button", { name: label, exact: true }).first());
        await visible(dialog().getByRole("button", { name: "Run", exact: true }));
        await click(dialog().getByRole("button", { name: "Run", exact: true }));
    };
    const noOverflow = async () => {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    };
    const runs = command => requests.filter(r => r.command === command);
    const take = async name => {
        await noOverflow();
        await dialog().evaluate(async element => {
            await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
            // Allow a frame after the final result layout/scroll changes.
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        await shot(name + (touch ? "-touch" : ""));
    };

    await page.setViewportSize(touch ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await reset("member");
    await openMember();
    await visible(page.getByText("$12,850,000", { exact: true }));
    await open("My stockpile");
    const stockpile = () => dialog().getByRole("region", { name: "Stockpile and warchest" });
    await visible(stockpile());
    await visible(stockpile().getByText("Missing warchest", { exact: true }));
    await visible(stockpile().getByText("Excess warchest", { exact: true }));
    await visible(stockpile().getByText("$600,000", { exact: true }));
    assert.ok(own(runs("nation stockpile").at(-1)?.args.nationOrAlliance), "read own nation");
    assert.equal(runs("nation stockpile").length, 1, "one stockpile command");
    assert.equal(await dialog().getByRole("button", { name: "Run", exact: true }).isVisible(), false);
    await click(dialog().getByRole("button", { name: "Change inputs", exact: true }));
    await visible(dialog().getByRole("button", { name: "Run", exact: true }));
    await click(dialog().getByRole("button", { name: "Hide inputs", exact: true }));
    await dialog().getByRole("button", { name: "Run", exact: true }).waitFor({ state: "hidden" });
    await visible(stockpile());
    assert.equal(runs("nation stockpile").length, 1, "disclosing original inputs does not rerun");
    await take("personal-stockpile");
    if (touch) {
        const fit = await stockpile().evaluate(el => ({ width: el.clientWidth, scrollWidth: el.scrollWidth,
            shortageHeader: [...el.querySelectorAll("th")].find(th => th.textContent.includes("Missing warchest"))?.getBoundingClientRect().right,
            right: el.getBoundingClientRect().right }));
        console.log("Touch stockpile matrix geometry", fit);
        if (fit.scrollWidth > fit.width) {
            await stockpile().evaluate(el => el.scrollLeft = el.scrollWidth);
            await take("personal-stockpile-excess");
            await stockpile().evaluate(el => el.scrollLeft = 0);
        }
    }

    const countLists = runs("grant_template list").length;
    await click(dialog().getByRole("button", { name: "Find grants", exact: true }));
    await visible(dialog().getByRole("button", { name: /NEXTCITY/ }));
    assert.equal(await dialog().getByRole("button", { name: /GROWTH/ }).count(), 0);
    assert.equal(runs("grant_template list").length, countLists + 1);
    await take("personal-grants");
    await click(dialog().getByRole("button", { name: /NEXTCITY/ }));
    await visible(dialog().getByText(/Nation must NOT have a city timer/i));
    await visible(dialog().getByText(/MANIFEST_DESTINY/));
    await visible(dialog().getByText("Requirements not met", { exact: true }));
    assert.equal(await dialog().getByRole("button", { name: "Review grant", exact: true }).count(), 0);
    const memberInfo = runs("grant_template info").at(-1)?.args;
    assert.equal(memberInfo?.template, "NEXTCITY");
    assert.ok(own(memberInfo?.receiver), "actual info binds own receiver");
    assert.equal(memberInfo?.value ?? "", "");
    assert.equal(runs("grant_template send").length, 0, "eligibility read never sends");
    await take("personal-grant-blocked");

    // The same role list can offer a warchest program independently of city
    // policy. Mira is genuinely blocked by the seeded active blockade.
    await click(dialog().getByRole("button", { name: /WAR_RESERVE/ }));
    const blockedWarchest = dialog().getByRole("region", { name: "Grant details for WAR_RESERVE" });
    await visible(blockedWarchest.getByText(/Nation must NOT be blockaded/i));
    await visible(blockedWarchest.getByText("Requirements not met", { exact: true }));
    assert.equal(await blockedWarchest.getByRole("button", { name: "Review grant", exact: true }).count(), 0);
    const blockedInfo = runs("grant_template info").at(-1)?.args;
    assert.equal(blockedInfo?.template, "WAR_RESERVE");
    assert.ok(own(blockedInfo?.receiver));
    assert.equal(runs("grant_template send").length, 0, "warchest eligibility read never sends");
    await take("personal-warchest-blocked");

    // The direct template entry remains useful without a stockpile prerequisite.
    await click(dialog().getByRole("button", { name: "Close", exact: true }));
    await page.getByRole("dialog").waitFor({ state:"hidden" });
    await open("Grant templates");
    await visible(dialog().getByRole("button", { name: /NEXTCITY/ }));
    await click(dialog().getByRole("button", { name: "Change inputs", exact: true }));
    await visible(dialog().getByRole("button", { name: "Run", exact: true }));
    await click(dialog().getByRole("button", { name: "Hide inputs", exact: true }));
    await dialog().getByRole("button", { name: "Run", exact: true }).waitFor({ state: "hidden" });
    await take("personal-direct-grants");

    await click(dialog().getByRole("button", { name: "Open /grant_template list page", exact: true }));
    await visible(page.getByRole("heading", { name: "/grant_template list", exact: true }));
    await click(page.getByRole("button", { name: /^Run \(/ }));
    const commandResult = page.getByRole("region", { name: "Command result", exact: true });
    await visible(commandResult.getByRole("button", { name: /NEXTCITY/ }));
    await click(commandResult.getByRole("button", { name: /NEXTCITY/ }));
    await visible(commandResult.getByRole("region", { name: "Grant details for NEXTCITY" }).getByText("Requirements not met", { exact: true }));
    await shot("personal-grant-page" + (touch ? "-touch" : ""));
    await page.goBack();
    await visible(dialog().getByRole("button", { name: "Run", exact: true }));
    await click(dialog().getByRole("button", { name: "Close", exact: true }));
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await visible(page.getByRole("region", { name: "Member overview" }));
    await click(page.getByRole("button", { name: "My stockpile", exact: true }).first());
    await click(dialog().getByRole("button", { name: "Open /nation stockpile page", exact: true }));
    await click(page.getByRole("button", { name: /^Run \(/ }));
    await visible(commandResult.getByRole("region", { name: "Stockpile and warchest" }));
    await click(commandResult.getByRole("button", { name: "Find grants", exact: true }));
    await visible(commandResult.getByRole("button", { name: /NEXTCITY/ }));
    await click(commandResult.getByRole("button", { name: "Stockpile", exact: true }));
    await visible(commandResult.getByRole("region", { name: "Stockpile and warchest" }));
    await shot("personal-stockpile-page" + (touch ? "-touch" : ""));
    await click(commandResult.getByRole("button", { name: "Clear result", exact: true }));
    await visible(page.getByRole("button", { name: /^Run \(/ }));
    console.log("PASS standalone grants and stockpile continuation/return");

    // A new ordinary entry with a quiet, eligible officer. Existing member
    // state has a real city timer, wrong policy and blockade, so its failure
    // cannot be replaced by a cheerful fabricated success in the fixture.
    await reset("officer");
    await openMember();
    await open("My stockpile");
    await visible(stockpile());
    await click(dialog().getByRole("button", { name: "Find grants", exact: true }));
    await visible(dialog().getByRole("button", { name: /GROWTH/ }));
    await click(dialog().getByRole("button", { name: /GROWTH/ }));
    await visible(dialog().getByText(/42,000,000/));
    await visible(dialog().getByRole("button", { name: "Review grant", exact: true }));
    const officerInfo = runs("grant_template info").at(-1)?.args;
    assert.equal(officerInfo?.template, "GROWTH");
    assert.ok(officerOwn(officerInfo?.receiver));
    await take("personal-grant-info");

    await click(dialog().getByRole("button", { name: "Review grant", exact: true }));
    const confirm = dialog().getByRole("button", { name: "Confirm", exact: true });
    await visible(confirm);
    const review = runs("grant_template send").at(-1)?.args;
    assert.equal(review?.template, "GROWTH");
    assert.ok(officerOwn(review?.receiver));
    assert.notEqual(review?.force?.toLowerCase(), "true");
    assert.equal(runs("grant_template send").length, 1);
    await confirm.scrollIntoViewIfNeeded();
    await take("personal-grant-review");
    await click(confirm);
    await visible(dialog().getByText(/GROWTH grant sent to Northglass/));
    await visible(dialog().getByText("SUCCESS", { exact: true }));
    const sent = runs("grant_template send").at(-1)?.args;
    assert.equal(sent?.template, "GROWTH");
    assert.ok(officerOwn(sent?.receiver));
    assert.equal(sent?.force?.toLowerCase(), "true");
    assert.equal(runs("grant_template send").length, 2, "one review and one confirmation");
    await take("personal-grant-success");

    // Return to the unchanged source result and refresh after a confirmed grant.
    await click(dialog().getByRole("button", { name: "Stockpile", exact: true }));
    await visible(dialog().getByText("Previous stockpile", { exact: true }));
    await visible(stockpile().getByText("$600,000", { exact: true }));
    await click(dialog().getByRole("button", { name: "Refresh stockpile", exact: true }));
    await visible(stockpile().getByText("$42,600,000", { exact: true }));
    await take("personal-grant-readback");

    // Warchest remains read-only here even when a positive allowance returns.
    await click(dialog().getByRole("button", { name: "Find grants", exact: true }));
    await click(dialog().getByRole("button", { name: /WAR_RESERVE/ }));
    const warDetails = () => dialog().getByRole("region", { name: "Grant details for WAR_RESERVE" });
    await visible(warDetails().getByText("2,000", { exact: true }));
    await visible(warDetails().getByText("3,000", { exact: true }));
    await visible(warDetails().getByText("Warchest template sending unavailable."));
    assert.equal(await warDetails().getByRole("button", { name: "Review grant", exact: true }).count(), 0);
    assert.equal(runs("grant_template send").length, 2);
    await take("personal-warchest-info");

    // Configured project/research are fixed goals; the actual Java output
    // places Cost on the same line. Other numeric templates require a value.
    for (const [name, value, cost] of [
        ["PROJECT_UP", "", "10,000,000"], ["RESEARCH_UP", "", "850,000"],
        ["LAND_UP", "2000", "2,400,000"], ["INFRA_UP", "2250", "3,200,000"],
        ["RAW_SUPPLY", "7", "1,200"],
    ]) {
        await click(dialog().getByRole("button", { name: new RegExp(name) }));
        const detail = dialog().getByRole("region", { name: "Grant details for " + name });
        await visible(detail.getByText(new RegExp(cost)));
        await visible(detail.getByRole("button", { name: "Review grant", exact: true }));
        const info = runs("grant_template info").at(-1)?.args;
        assert.equal(info?.template, name);
        assert.ok(officerOwn(info?.receiver));
        assert.equal(info?.value ?? "", value);
    }
    await take("personal-raw-grant");

    // Default builds use the actual non-force review because the current
    // no-value info path does not parse a build.
    await click(dialog().getByRole("button", { name: /BUILD_UP/ }));
    const build = dialog().getByRole("region", { name: "Grant details for BUILD_UP" });
    await click(build.getByRole("button", { name: "Review grant", exact: true }));
    await visible(build.getByRole("button", { name: "Confirm", exact: true }));
    assert.equal(await build.getByRole("button", { name: "Confirm", exact: true }).isEnabled(), true);
    assert.equal(runs("grant_template send").at(-1)?.args.customValue, undefined);
    await take("personal-build-review");
    await click(build.getByRole("button", { name: "Cancel", exact: true }));
    await click(dialog().getByRole("button", { name: "Close", exact: true }));
    await page.getByRole("dialog").waitFor({ state: "hidden" });

    // Pick a specific other alliance member from the ordinary roster.
    const roster = page.getByRole("link", { name: "Members & applicants", exact: true }).first();
    if (!await roster.isVisible()) {
        const browse = page.getByRole("button", { name: "Browse tools" });
        if (await browse.isVisible()) await click(browse);
        if (!await roster.isVisible()) await click(page.getByRole("button", { name: "Internal Affairs", exact: true }));
    }
    await click(roster);
    await visible(page.getByRole("heading", { name: "Members & applicants", exact: true }));
    await click(page.getByRole("button", { name: "Inspect Meridian Vale", exact: true }));
    await click(dialog().getByRole("tab", { name: "Deposit balance", exact: true }));
    await click(dialog().getByRole("button", { name: "Grant templates", exact: true }));
    await visible(dialog().getByText("Grants for Meridian Vale", { exact: true }));
    await visible(dialog().getByRole("button", { name: /INFRA_UP/ }));
    assert.equal(await dialog().getByRole("button", { name: /GROWTH|RAW_SUPPLY|OLD_CITY/ }).count(), 0);
    assert.equal(runs("grant_template list").at(-1)?.args.listDisabled, "true");
    await click(dialog().getByRole("button", { name: /INFRA_UP/ }));
    const staffDetail = dialog().getByRole("region", { name: "Grant details for INFRA_UP" });
    await visible(staffDetail.getByText("Recipient's bracket", { exact: true }));
    await visible(staffDetail.getByText(/3,200,000/));
    assert.equal(runs("grant_template info").at(-1)?.args.receiver, "nation:92003");
    await staffDetail.getByRole("textbox", { name: "Target infrastructure per city" }).fill("2100");
    assert.equal(await staffDetail.getByRole("button", { name: "Review grant", exact: true }).count(), 0);
    await click(staffDetail.getByRole("button", { name: "Check cost & requirements", exact: true }));
    await visible(staffDetail.getByText(/1,800,000/));
    assert.equal(runs("grant_template info").at(-1)?.args.value, "2100");
    await take("staff-infra-grant");
    await click(staffDetail.getByRole("button", { name: "Review grant", exact: true }));
    const staffConfirm = staffDetail.getByRole("button", { name: "Confirm", exact: true });
    await visible(staffConfirm);
    assert.equal(await staffConfirm.isEnabled(), true);
    assert.equal(runs("grant_template send").at(-1)?.args.receiver, "nation:92003");
    assert.equal(runs("grant_template send").at(-1)?.args.customValue, "2100");
    assert.equal(runs("grant_template send").at(-1)?.args.force, undefined);
    await take("staff-infra-review");
    await click(staffConfirm);
    await visible(staffDetail.getByText(/INFRA_?UP grant sent to Meridian Vale/));
    await visible(staffDetail.getByText("SUCCESS", { exact: true }));
    assert.equal(runs("grant_template send").at(-1)?.args.receiver, "nation:92003");
    assert.equal(runs("grant_template send").at(-1)?.args.customValue, "2100");
    assert.equal(runs("grant_template send").at(-1)?.args.force, "true");
    await take("staff-infra-success");
    console.log("PASS own stockpile, role/eligibility, city and broader growth grants, default build review, gated warchest, and one explicit staff recipient (fixture)");
}
