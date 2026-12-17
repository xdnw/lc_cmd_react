import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { startLabServer } from "./server.mjs";

// Reuse real roster, announcement, and Discord role providers. All writes
// below are fixture operations; no external browsing or account access.
process.env.LC_LAB_MEMBER_ACCESS = "1";
process.env.LC_LAB_MEMBER_ACCESS_SCALE = "1";
process.env.LAB_AUDIT_SCENARIO = "scale";
const runDir = join("test-results", "checked-actions-" + Date.now());
await mkdir(runDir, { recursive: true });
console.log("Checked Actions captures:", runDir);
const lab = await startLabServer();
const browser = await chromium.launch({ headless: true, args: ["--disable-background-networking","--no-pings","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
try {
    for (const touch of [false, true]) {
        const context = await browser.newContext({ viewport: touch ? {width:390,height:844} : {width:1440,height:900}, hasTouch: touch, serviceWorkers:"block" });
        await context.route("**/*", route => new URL(route.request().url()).origin === lab.origin ? route.continue() : route.abort());
        await context.routeWebSocket("**/*", route => route.url().startsWith("ws://127.0.0.1:"+lab.port+"/") ? route.connectToServer() : route.close());
        const page = await context.newPage();
        page.setDefaultTimeout(25000);
        page.on("pageerror", error => console.error("[page]", error.message));
        const requests = [];
        page.on("request", req => {
            const url = new URL(req.url());
            if (/\/sse\/(announcement create|role mask)$/.test(decodeURIComponent(url.pathname))) requests.push({ path: decodeURIComponent(url.pathname), args: url.searchParams });
        });
        const shot = name => page.screenshot({path:join(runDir,(touch?"touch-":"desktop-")+name+".png")});
        const button = name => page.getByRole("button", {name,exact:true});
        const check = name => page.getByRole("checkbox", {name:"Select "+name,exact:true});
        const close = modal => modal.getByRole("button",{name:"Close",exact:true}).click();
        const searchRoster = page.getByRole("searchbox",{name:"Search roster",exact:true});
        const selectAction = async count => {
            await button("Actions for selected nations").click();
            const dialog = page.getByRole("dialog",{name:count+" selected · Actions",exact:true});
            await dialog.waitFor();
            return dialog;
        };
        const reset = async profile => {
            await page.goto(lab.origin+"/__lab");
            await page.getByRole("button",{name:profile==="officer"?/Rowan/:/Mira/}).click();
            await page.getByRole("heading",{name:"Locutus",exact:true}).first().waitFor({timeout:65000});
            const tools = button("Browse tools");
            let navigation = page;
            if (await tools.isVisible()) {
                await tools.click();
                navigation = page.getByRole("dialog",{name:"Navigation"});
            }
            const route = navigation.getByRole("link",{name:"Members & applicants",exact:true}).first();
            if (!await route.isVisible()) await navigation.getByRole("button",{name:"Internal Affairs",exact:true}).click();
            await route.click();
            await check("Alder Reach").waitFor();
        };
        try {
            await reset("officer");
            // Two reviewed recipients, one deliberate exclusion, all three
            // originally checked (two hidden by the roster search).
            await check("Alder Reach").check();
            await check("Northglass").check();
            await check("Meridian Vale").check();
            await searchRoster.fill("Northglass");
            await page.getByText(/3 selected.*2 hidden/).waitFor();
            const chooser = await selectAction(3);
            const actionSearch = chooser.getByRole("combobox",{name:"Search selected actions"});
            await actionSearch.fill("transfer");
            await chooser.getByRole("button",{name:"Prepare transfer sheet",exact:true}).waitFor();
            await chooser.getByRole("button",{name:"Discord roles",exact:true}).waitFor();
            await chooser.getByRole("button",{name:"Announce",exact:true}).waitFor();
            await shot("chooser-search");
            await chooser.getByRole("button",{name:"Announce",exact:true}).click();
            const composer = page.getByRole("region",{name:"New announcement"});
            await composer.getByRole("checkbox",{name:"Alder Reach",exact:true}).waitFor();
            for (const name of ["Alder Reach","Northglass","Meridian Vale"]) assert.ok(await composer.getByRole("checkbox",{name,exact:true}).isChecked());
            assert.equal(await composer.getByRole("checkbox",{name:"Fern Crossing",exact:true}).count(),0);
            await composer.getByRole("checkbox",{name:"Meridian Vale",exact:true}).uncheck();
            await composer.getByLabel("Subject").fill("Checked roster exercise");
            const message = composer.getByLabel("Message",{exact:true});
            await message.fill("Review the plan.");
            await composer.getByLabel("Phrase 1",{exact:true}).fill("Review");
            await composer.getByLabel("Alternative 1 for phrase 1",{exact:true}).fill("Check");
            await shot("announcement-draft");
            await composer.getByRole("button",{name:"Review announcement"}).click();
            const confirm = composer.getByRole("button",{name:"Confirm",exact:true});
            await confirm.waitFor();
            const reviewed = requests.filter(r=>r.path.endsWith("announcement create"));
            assert.equal(reviewed.length,1);
            assert.equal(reviewed[0].args.get("sendTo"),"nation:92001,nation:92002");
            assert.equal(reviewed[0].args.has("force"),false);
            assert.equal(reviewed[0].args.get("replacements"),"Review|Check");
            await confirm.click();
            await composer.getByText(/Announcement ID: /).waitFor();
            const sent = requests.filter(r=>r.path.endsWith("announcement create"));
            assert.equal(sent.length,2);
            assert.equal(sent[1].args.get("sendTo"),"nation:92001,nation:92002");
            assert.equal(sent[1].args.get("force"),"true");
            await shot("announcement-result");
            await composer.getByRole("button",{name:"Done",exact:true}).click();
            assert.equal(await actionSearch.inputValue(),"transfer");
            await close(chooser);
            await page.getByText(/3 selected.*2 hidden/).waitFor();
            assert.ok(await check("Northglass").isChecked());
            await searchRoster.fill("");
            for (const name of ["Alder Reach","Northglass","Meridian Vale"]) assert.ok(await check(name).isChecked());

            // Individual Member Access is still in the same slot.
            await button("Clear").click();
            await check("Alder Reach").check();
            const single = await selectAction(1);
            await single.getByRole("button",{name:"Discord access",exact:true}).waitFor();
            assert.equal(await single.getByRole("button",{name:"Discord roles",exact:true}).count(),0);
            await close(single);
            await button("Clear").click();

            // Larger group, using the normal shared roster selection and hidden
            // checks. The scale fixture contains 36 nations, 23 registered.
            const all = page.getByRole("button",{name:"Select 36 matching",exact:true});
            if (await all.isVisible()) await all.click();
            else await page.getByRole("checkbox",{name:/Select.*matching/i}).check();
            await searchRoster.fill("Northglass");
            await page.getByText(/36 selected.*35 hidden/).waitFor();
            const large = await selectAction(36);
            await large.getByRole("button",{name:"Discord roles",exact:true}).click();
            const roles = page.getByRole("dialog",{name:"36 selected · Discord roles",exact:true});
            const row = name => roles.getByRole("row").filter({has:page.getByRole("link",{name,exact:true})});
            await row("Alder Reach").getByRole("link",{name:"Mira",exact:true}).waitFor();
            await row("Fern Crossing").getByText("Not registered",{exact:true}).waitFor();
            const pickRole = async name => {
                const picker = roles.getByRole("group",{name:"Discord role"}).getByRole("combobox");
                await picker.fill(name);
                await page.getByRole("option",{name,exact:true}).click();
            };
            await pickRole("Alliance member");
            await row("Alder Reach").getByText("Absent",{exact:true}).waitFor();
            await row("Northglass").getByText("Present",{exact:true}).waitFor();
            const roleStatus = roles.getByLabel("Member status");
            const memberSearch = roles.getByRole("searchbox",{name:"Search selected members"});
            const review = roles.getByRole("button",{name:"Review",exact:true});
            assert.ok(await review.isDisabled());
            await roleStatus.selectOption("Unresolved");
            await memberSearch.fill("Cedar 27");
            await row("Cedar 27").getByText("Not registered",{exact:true}).waitFor();
            assert.equal(await row("Alder Reach").count(),0);
            await shot("role-find-unresolved");
            // Bulk exclusion is explicit and uses every unresolved member, not
            // the presentation filter. Review resets the display to all rows.
            await roles.getByRole("button",{name:"Exclude 13 unresolved",exact:true}).click();
            await review.click();
            assert.equal(await memberSearch.inputValue(),"");
            assert.equal(await roleStatus.inputValue(),"all");
            await roles.getByText(/23 members · 12 changes/).waitFor();
            await shot("role-review");
            await roles.getByRole("button",{name:"Confirm add",exact:true}).click();
            await row("Alder Reach").getByText("Pending",{exact:true}).waitFor();
            await row("Northglass").getByText("Already present",{exact:true}).waitFor();
            const masks = () => requests.filter(r=>r.path.endsWith("role mask"));
            assert.equal(masks().length,1);
            const ids = ["900000000000000201", "900000000000000202", "900000000000000204",
                ...Array.from({length:20}, (_,i)=>(900000000000000500n+BigInt(i)).toString())].map(id=>"<@"+id+">").join("|");
            assert.equal(masks()[0].args.get("members"),ids);
            assert.equal(masks()[0].args.get("role"),"900000000000000401");
            assert.equal(masks()[0].args.get("toggleMaskFromOthers"),"false");
            await roleStatus.selectOption("Pending");
            assert.equal(await row("Northglass").count(),0);
            await shot("role-pending");
            await roleStatus.selectOption("Excluded");
            await memberSearch.fill("Fern");
            await row("Fern Crossing").getByText("Excluded",{exact:true}).waitFor();
            await shot("role-excluded");
            await memberSearch.fill("");
            await roleStatus.selectOption("all");
            await page.waitForTimeout(2700); // fixture queue settles after delay
            await roles.getByRole("button",{name:"Check roles again",exact:true}).click();
            await row("Alder Reach").getByText("Added",{exact:true}).waitFor();
            assert.equal(masks().length,1);
            // The same group and explicit exclusion set continue to a second,
            // separately reviewed role, not implicit multi-role fan-out.
            await roles.getByRole("button",{name:"New change",exact:true}).click();
            await pickRole("Recruit");
            await row("Alder Reach").getByText("Absent",{exact:true}).waitFor();
            await review.click();
            await roles.getByRole("button",{name:"Confirm add",exact:true}).click();
            await row("Alder Reach").getByText("Pending",{exact:true}).waitFor();
            assert.equal(masks().length,2);
            assert.equal(masks()[1].args.get("members"),ids);
            assert.equal(masks()[1].args.get("role"),"900000000000000403");
            await close(roles);
            await close(large);
            await page.getByText(/36 selected.*35 hidden/).waitFor();
            assert.ok(await check("Northglass").isChecked());

            // The public population remains public even for the officer.
            await page.goto(lab.origin+"/#/nations/"+encodeURIComponent("nation:92005"));
            await check("Greypoint").check();
            assert.equal(await button("Actions for selected nations").count(),0);
            assert.equal(await button("Discord roles").count(),0);
            assert.equal(await button("Announce").count(),0);
            console.log("PASS checked actions normal-entry, exact hidden selection, announcement review/result, individual entry, 36-member refinement and two deliberate role edits, public boundary ("+(touch?"touch":"desktop")+")");
        } catch (error) {
            await shot("failure");
            console.error((await page.locator("body").innerText()).slice(0,3500));
            throw error;
        } finally { await context.close(); }
    }
} finally { await browser.close(); await lab.close(); }
