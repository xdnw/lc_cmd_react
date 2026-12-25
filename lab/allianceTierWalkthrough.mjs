import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { startLabServer } from "./server.mjs";

process.env.LAB_ALLIANCE_PERIOD = "1";
const { origin, port, close } = await startLabServer();
const captures = join("test-results", "alliance-tier-" + Date.now() + "-" + process.pid);
await mkdir(captures, { recursive: true });
let browser, page;
try {
    browser = await chromium.launch({ headless: true, args: ["--disable-background-networking", "--no-pings", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
    for (const touch of [false, true]) {
        const context = await browser.newContext({
            viewport: touch ? {width:390,height:844} : {width:1440,height:900},
            hasTouch: touch, serviceWorkers: "block",
        });
        await context.grantPermissions(["clipboard-read", "clipboard-write"], {origin});
        await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort("blockedbyclient"));
        await context.routeWebSocket("**/*", route => route.url().startsWith("ws://127.0.0.1:"+port+"/") ? route.connectToServer() : route.close());
        page = await context.newPage();
        page.setDefaultTimeout(30000);
        const shot = name => page.screenshot({path:join(captures, (touch?"touch-":"desktop-")+name+".png")});
        const table = page.getByRole("table").last();
        const generate = () => page.getByRole("button", { name: "Generate Table" }).click();
        const enter = async () => {
            await page.getByRole("main").getByRole("link", {name:/Tables|Table Builder/i}).first().click();
            await page.getByLabel("Table subject").waitFor();
        };
        const checkTier = async () => {
            await table.getByRole("columnheader", { name:/Members \(\+change\)/ }).waitFor();
            await table.getByRole("link", {name:"Copper Coast",exact:true}).waitFor();
            const first = table.locator("tbody tr").first();
            assert.match(await first.innerText(), /Harbor Council/);
            const copper = table.getByRole("row").filter({hasText:"Copper Coast"});
            const harbor = table.getByRole("row").filter({hasText:"Harbor Council"});
            const quiet = table.getByRole("row").filter({hasText:"Quiet Harbor"});
            assert.match(await copper.innerText(), /20 \(\+2\)/);
            assert.match(await harbor.innerText(), /25 \(-5\)/);
            assert.match(await quiet.innerText(), /0 \(-3\)/);
            assert.ok(!(await table.innerText()).includes("|~|"), "packed tier strings must not leak into the displayed result");
            if (touch) {
                await table.getByText("Members ±",{exact:true}).waitFor();
                const geometry = await table.evaluate(el => {
                    const area = el.parentElement.getBoundingClientRect();
                    return [...el.querySelectorAll("thead th")].map(th => {
                        const box = th.getBoundingClientRect();
                        return {title: th.querySelector("button")?.title, width: box.width, visible: box.left >= area.left && box.right <= area.right};
                    });
                });
                assert.deepEqual(geometry.filter(column=>column.visible).slice(0,4).map(column=>column.title), ["Alliance","Members (+change)","c1-c9","c10-c19"]);
                console.log("390px tier comparison",geometry.slice(0,4));
            }
        };
        await page.goto(origin+"/__lab");
        await page.getByRole("button", {name:/Rowan/}).click();
        await enter();
        await page.getByLabel("Table subject").selectOption("DBAlliance");
        await page.getByLabel("Selection presets").selectOption("All");
        if (!await page.getByLabel("Column presets").isVisible()) await page.getByRole("button",{name:/^Columns \d+$/}).click();
        await page.getByLabel("Column presets").selectOption("City Tier Change (30d)");
        await page.getByRole("dialog").getByRole("button",{name:"Apply",exact:true}).click();
        await generate();
        await checkTier();
        await shot("applied");
        await table.getByRole("row").filter({hasText:"Harbor Council"}).getByRole("button",{name:"25 (-5)",exact:true}).click();
        const inspection = page.getByRole("dialog",{name:"Members (+change)"});
        assert.match(await inspection.innerText(), /Current: 25/);
        assert.match(await inspection.innerText(), /Baseline: 30/);
        assert.match(await inspection.innerText(), /Change: -5/);
        await shot("exact-tier");
        await page.keyboard.press("Escape");
        await inspection.waitFor({state:"hidden"});
        if (touch) {
            await table.evaluate(el => { el.parentElement.scrollLeft=el.parentElement.scrollWidth; });
            const scroll = await table.evaluate(el => {
                const area = el.parentElement;
                const headers = el.querySelectorAll("thead th");
                return { moved: area.scrollLeft > 0, pin: Math.abs(headers[0].getBoundingClientRect().left - area.getBoundingClientRect().left), last: headers[headers.length-1].getBoundingClientRect().right <= area.getBoundingClientRect().right };
            });
            assert.ok(scroll.moved && scroll.pin <= 2 && scroll.last);
            await shot("scrolled-tier");
            await table.evaluate(el => { el.parentElement.scrollLeft=0; });
        }
        await page.getByRole("button",{name:"Saved views",exact:true}).click();
        await page.getByRole("dialog").getByLabel("Save applied view as").fill("City tiers monthly");
        await page.getByRole("dialog").getByRole("button",{name:"Save",exact:true}).click();
        await page.getByRole("dialog").getByRole("button",{name:"City tiers monthly",exact:true}).waitFor();
        await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
        await page.getByRole("dialog").waitFor({state:"hidden"});
        // Reload the exact builder definition, then generate anew.
        await page.reload();
        await generate();
        await checkTier();
        await shot("reloaded-builder");
        // The ordinary Share action carries the same definition into /view_table.
        await page.getByRole("button",{name:"Share",exact:true}).click();
        await page.getByRole("dialog").getByText("URL copied to clipboard",{exact:true}).waitFor();
        const url = await page.evaluate(() => navigator.clipboard.readText());
        assert.match(url, /#\/view_table\?/);
        await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
        await page.getByRole("dialog").waitFor({state:"hidden"});
        await page.goto(url);
        await checkTier();
        await shot("shared");
        await page.reload();
        await checkTier();
        // Directly refine the shared table, maintaining packed renderer meaning and updating the applied URL.
        const periodButton = page.getByRole("button", {name:"Edit City Tier Change period"});
        await periodButton.waitFor();
        const beforePeriod = await periodButton.getAttribute("title");
        await periodButton.click();
        const dialog = page.getByRole("dialog");
        await dialog.locator('input[type="datetime-local"]').first().fill(new Date(Date.now()-60*86400000).toISOString().slice(0,19));
        await dialog.getByRole("button",{name:"Generate Table",exact:true}).click();
        await page.waitForFunction(previous => {
            const button=document.querySelector('button[aria-label="Edit City Tier Change period"]');
            return button && !button.disabled && button.title!==previous && button.getClientRects().length>0;
        },beforePeriod);
        await checkTier();
        const refinedPeriod = await periodButton.getAttribute("title");
        await page.reload();
        await checkTier();
        assert.equal(await periodButton.getAttribute("title"),refinedPeriod);
        await shot("shared-refined-reload");
        // Cold normal entry, named saved definition, fresh generated result.
        await page.goto(origin+"/#/home");
        await page.reload();
        await enter();
        await page.getByRole("button",{name:"Saved views",exact:true}).click();
        await page.getByRole("dialog").getByRole("button",{name:"City tiers monthly",exact:true}).click();
        await page.getByRole("dialog").waitFor({state:"hidden"});
        assert.equal(await page.getByRole("button",{name:"Edit population"}).count(), 0);
        await generate();
        await checkTier();
        await shot("returned-saved");
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await context.close();
    }
    console.log("City tier desktop/touch reusable comparison walkthrough passed",captures);
} catch (error) {
    console.error(error);
    if (page) {
        console.error("route",page.url());
        console.error((await page.locator("body").innerText()).slice(0,6000));
        await page.screenshot({path:join(captures,"failure.png")});
    }
    process.exitCode=1;
} finally { await browser?.close(); await close(); }
