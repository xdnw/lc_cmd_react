import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { startLabServer } from "./server.mjs";
process.env.LAB_ALLIANCE_PERIOD = "1";
const { origin, port, close } = await startLabServer();
const runDir = join("test-results", "alliance-period-" + Date.now() + "-" + process.pid);
await mkdir(runDir, { recursive: true });
let browser, page;
try {
    browser = await chromium.launch({headless:true,args:["--disable-background-networking","--no-pings","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
    for (const touch of [false,true]) {
        const context = await browser.newContext({viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch,serviceWorkers:"block",acceptDownloads:true});
        await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort("blockedbyclient"));
        await context.routeWebSocket("**/*",route=>route.url().startsWith("ws://127.0.0.1:"+port+"/")?route.connectToServer():route.close());
        page = await context.newPage();
        page.setDefaultTimeout(30000);
        page.on("pageerror",err=>console.warn("[page error]",err.message));
        const visible = loc=>loc.first().waitFor({state:"visible"});
        const shot = name=>page.screenshot({path:join(runDir,(touch?"touch-":"desktop-")+name+".png")});
        const generate = ()=>page.getByRole("button",{name:"Generate Table"}).click();
        const table = page.getByRole("table").last();
        const checkLeading = async labels => {
            if (!touch) return;
            const geometry = await table.evaluate(el => {
                const area = el.parentElement.getBoundingClientRect();
                return [...el.querySelectorAll("thead th")].map(th => {
                    const box = th.getBoundingClientRect();
                    return {title: th.querySelector("button")?.title, width: box.width, visible: box.left >= area.left && box.right <= area.right};
                });
            });
            assert.deepEqual(geometry.filter(column => column.visible).slice(0,labels.length).map(column => column.title), labels);
            console.log("390px leading comparison",geometry.slice(0,labels.length));
        };
        const presets = page.getByLabel("Column presets");
        const selectPreset=async(name,history=false)=>{
            await presets.selectOption(name);
            const dialog=page.getByRole("dialog");
            await visible(dialog.getByRole("button",{name:"Apply",exact:true}));
            if (history) {
                const localDate = days => new Date(Date.now()-days*86400000).toISOString().slice(0,19);
                await dialog.locator('input[type="datetime-local"]').nth(0).fill(localDate(60));
                await dialog.locator('input[type="datetime-local"]').nth(1).fill(localDate(15));
            }
            await shot(name.startsWith("Asset")?"asset-period":"investment-period");
            await dialog.getByRole("button",{name:"Apply",exact:true}).click();
        };
        await page.goto(origin+"/");
        await visible(page.getByRole("heading",{name:"Locutus",exact:true}));
        let entry=page.getByRole("link",{name:/Tables|Table Builder/i}).first();
        if (!await entry.isVisible()) {
            const tools=page.getByRole("button",{name:"Browse tools",exact:true}).first();
            if (await tools.isVisible()) await tools.click();
            if (!await entry.isVisible()) await page.getByRole("button",{name:"Stats",exact:true}).first().click();
        }
        await entry.click();
        await visible(page.getByLabel("Table subject"));
        await page.getByLabel("Table subject").selectOption("DBAlliance");
        await page.getByLabel("Selection presets").selectOption("All");
        if (!await page.getByLabel("Column presets").isVisible()) await page.getByRole("button",{name:"Edit selection"}).click();
        await visible(presets);
        const choices=await presets.locator("option").allTextContents();
        assert.ok(choices.includes("City Growth (30d)"));
        assert.ok(!choices.includes("Growth (30d)")&&!choices.includes("Normalized Growth (30d)"));
        await selectPreset("Asset Change (30d)");
        await generate();
        await visible(table.getByRole("columnheader",{name:/Assets Δ/}));
        await visible(table.getByRole("link",{name:/Copper Coast/}));
        await visible(page.getByRole("button",{name:"Edit Asset Change period"}));
        if (touch) await visible(table.getByText("Mbrs Δ", {exact:true}));
        await checkLeading(["Alliance","Assets Δ $","Members Δ","Cities Δ"]);
        await shot("asset-result");
        const committedPeriod=page.getByRole("button",{name:"Edit Asset Change period"});
        const beforePeriod=await committedPeriod.getAttribute("title");
        await committedPeriod.click();
        const directDialog=page.getByRole("dialog");
        await visible(directDialog.getByRole("button",{name:"Generate Table",exact:true}));
        const oldStart=await directDialog.locator('input[type="datetime-local"]').first().inputValue();
        assert.ok(oldStart);
        const date=days=>new Date(Date.now()-days*86400000).toISOString().slice(0,19);
        await directDialog.locator('input[type="datetime-local"]').first().fill(date(60));
        await shot("direct-period-dialog");
        await directDialog.getByRole("button",{name:"Generate Table",exact:true}).click();
        await page.waitForFunction(previous => {
            const button=document.querySelector('button[aria-label="Edit Asset Change period"]');
            return button && !button.disabled && button.title!==previous && button.getClientRects().length>0;
        },beforePeriod);
        await visible(table.getByRole("columnheader",{name:/Assets Δ/}));
        await page.getByRole("region",{name:"Table composer"}).waitFor({state:"hidden"});
        await shot("asset-period-refined");
        if (!await page.getByLabel("Column presets").isVisible()) await page.getByRole("button",{name:"Edit selection"}).click();
        await selectPreset("Retained Investment (30d)",true);
        // Draft preset is not an implicit query.
        await visible(table.getByRole("columnheader",{name:/Assets Δ/}));
        await generate();
        await visible(table.getByRole("columnheader",{name:/City buys\/member/}));
        await visible(table.getByRole("link",{name:/Copper Coast/}));
        await visible(page.getByRole("button",{name:"Edit Retained Investment period"}));
        if (touch) await visible(table.getByText("Retained $/mbr", {exact:true}));
        await checkLeading(["Alliance","City buys/member","Retained $/member"]);
        await shot("investment-result");
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        const heads=await table.locator("thead th").allTextContents();
        assert.ok(heads.some(h=>h.includes("End members")));
        await page.getByRole("button",{name:"Export"}).click();
        const promise=page.waitForEvent("download");
        await page.getByRole("menuitem",{name:"Download TSV",exact:true}).click();
        const file=await promise;
        const [header,...data]=(await readFile(await file.path(),"utf8")).trimEnd().split(/\r?\n/).map(line=>line.split("\t"));
        const records=data.map(row=>Object.fromEntries(header.map((name,i)=>[name,row[i]])));
        console.log((touch?"touch":"desktop")+" retained comparison "+JSON.stringify(records));
        const copper=records.find(row=>row.Alliance.includes("Copper Coast"));
        const empty=records.find(row=>row.Alliance.includes("Quiet Harbor"));
        const silver=records.find(row=>row.Alliance.includes("Silver Union"));
        const amber=records.find(row=>row.Alliance.includes("Amber League"));
        assert.equal(Number(copper["End members"]),10);
        assert.equal(Number(copper["City buys/member"]),0.8);
        assert.equal(Number(copper["Retained $/member"]),70e6);
        assert.equal(Number(copper["Retained/revenue"]),0.5);
        assert.equal(empty["City buys/member"],"");
        assert.equal(empty["Retained/revenue"],"");
        assert.equal(amber["Retained $/member"],"");
        assert.equal(silver["Retained/revenue"],"");
        assert.equal(silver["City buys/member"],"0");
        const quietCells=table.getByRole("row").filter({hasText:"Quiet Harbor"}).locator("td");
        const silverCells=table.getByRole("row").filter({hasText:"Silver Union"}).locator("td");
        assert.equal((await quietCells.nth(1).innerText()).trim(),"—");
        assert.equal((await silverCells.nth(1).innerText()).trim(),"0");
        const exactValue = table.getByRole("row").filter({hasText:"Copper Coast"}).locator("td").nth(2).getByRole("button");
        await exactValue.click();
        const inspection = page.getByRole("dialog", {name:"Retained $/member"});
        await inspection.getByText("70,000,000",{exact:true}).waitFor();
        await shot("investment-exact");
        await page.keyboard.press("Escape");
        await inspection.waitFor({state:"hidden"});
        if(touch){
            await table.evaluate(el=>{el.parentElement.scrollLeft=el.parentElement.scrollWidth});
            const scroll = await table.evaluate(el => {
                const area = el.parentElement;
                const headers = el.querySelectorAll("thead th");
                return { moved: area.scrollLeft > 0, pin: Math.abs(headers[0].getBoundingClientRect().left - area.getBoundingClientRect().left), last: headers[headers.length-1].getBoundingClientRect().right <= area.getBoundingClientRect().right };
            });
            assert.ok(scroll.moved && scroll.pin <= 2 && scroll.last);
            await shot("investment-scrolled");
        }
        if (!await page.getByLabel("Column presets").isVisible()) await page.getByRole("button",{name:"Edit selection"}).click();
        await visible(page.getByRole("button",{name:"+ Column",exact:true}));
        await shot("edit-columns");
        await context.close();
    }
    console.log("Alliance period desktop/touch walkthrough passed",runDir);
} catch(error) {
    console.error(error);
    if(page) { console.error("route",page.url()); console.error((await page.locator("body").innerText()).slice(0,6000)); await page.screenshot({path:join(runDir,"failure.png")}); }
    process.exitCode=1;
} finally { await browser?.close(); await close(); }
