import assert from "node:assert/strict";

export async function checkNationRevenue({ page, reset, visible, shot, touch, go }) {
    const requests = [];
    page.on("request", request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/sse/")) requests.push({ command: decodeURIComponent(url.pathname.slice(5)).replaceAll("/", " "), args: Object.fromEntries(url.searchParams) });
    });
    const runs = command => requests.filter(entry => entry.command === command);
    const click = locator => touch ? locator.tap() : locator.click();
    const dialog = () => page.getByRole("dialog").last();
    const result = () => dialog().getByRole("region", {name:"Daily nation revenue by resource"});
    const open = async () => {
        await click(page.getByRole("button", { name: "Revenue & upkeep", exact: true }).first());
        await visible(dialog().getByRole("button", {name:"Run", exact:true}));
        await click(dialog().getByRole("button", {name:"Run", exact:true}));
        await visible(result());
    };
    const capture = async label => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await dialog().evaluate(async el => {
            await Promise.allSettled(el.getAnimations().map(a => a.finished));
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        });
        await shot(label + (touch ? "-touch" : ""));
    };
    await page.setViewportSize(touch ? {width:390,height:844} : {width:1440,height:900});
    await reset("member");
    const tools = page.getByRole("button", { name: "Browse tools" });
    if (await tools.isVisible()) await click(tools);
    const member = page.getByRole("link", { name: "Member Overview", exact: true }).first();
    if (!(await member.isVisible())) await click(page.getByRole("button", { name: "Member", exact: true }));
    await click(member);
    await visible(page.getByRole("region", {name:"Member overview"}));
    await open();
    assert.match(runs("nation revenue").at(-1).args.nations, /92001/);
    assert.equal(runs("nation revenue").length, 1);
    assert.equal(runs("nation stockpile").length, 0);
    await visible(result().getByText("Military upkeep", {exact:true}));
    await visible(result().getByText("Trade bonus", {exact:true}));
    await visible(dialog().getByText("$1,500,000", {exact:false}));
    await visible(dialog().getByText("Revenue is not sustainable", {exact:true}));
    await capture("nation-revenue");
    await click(dialog().getByRole("button", {name:"Change inputs", exact:true}));
    await visible(dialog().getByRole("button", {name:"Run", exact:true}));
    await click(dialog().getByRole("button", {name:"Hide inputs", exact:true}));
    await dialog().getByRole("button", {name:"Run", exact:true}).waitFor({state:"hidden"});
    assert.equal(runs("nation revenue").length, 1);
    await click(dialog().getByRole("button", {name:"Check my stockpile", exact:true}));
    await visible(dialog().getByRole("region", {name:"Daily shortfalls and stockpile"}));
    await visible(dialog().getByText("Gasoline · Out now", {exact:true}));
    assert.equal(runs("nation stockpile").length, 1);
    assert.match(runs("nation stockpile")[0].args.nationOrAlliance, /92001/);
    await capture("nation-revenue-coverage");
    await reset("member");
    await go("/nation/92002");
    await visible(page.getByRole("button", {name:"Revenue & upkeep", exact:true}));
    await open();
    assert.match(runs("nation revenue").at(-1).args.nations, /92002/);
    await visible(dialog().getByText("Equilibrium tax rate: 15%", {exact:true}));
    assert.equal(await dialog().getByRole("button", {name:"Check my stockpile", exact:true}).count(), 0);
    assert.equal(runs("nation stockpile").length, 1);
    await capture("nation-revenue-inspected");
    await click(dialog().getByRole("button", {name:"Open /nation revenue page", exact:true}));
    await visible(page.getByRole("button", {name:/^Run \(/}));
    // Expanding transfers the same current-scope draft to the ordinary page.
    await page.getByLabel("Optional arguments").selectOption("arg:includeWarCosts");
    await page.getByPlaceholder("e.g. 1w10h3m25s").fill("7d");
    await click(page.getByRole("button", {name:/^Run \(/}));
    await visible(page.getByRole("region", {name:"Daily nation revenue by resource"}));
    await visible(page.getByRole("region", {name:"Daily nation revenue by resource"}).getByText("War cost", {exact:true}));
    assert.ok(runs("nation revenue").at(-1).args.includeWarCosts);
    await visible(page.getByText("War history: 1w average", {exact:true}));
    assert.match(runs("nation revenue").at(-1).args.nations, /92002/);
    await shot("nation-revenue-page" + (touch ? "-touch" : ""));
    console.log("PASS own revenue, explicit stockpile read and limiting deficit, inspected nation without stockpile (fixture)");
}
