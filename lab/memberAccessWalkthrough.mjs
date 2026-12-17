import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { startLabServer } from "./server.mjs";
process.env.LC_LAB_MEMBER_ACCESS = "1";
const legacy = process.argv.includes("--legacy");
const assignable = process.argv.includes("--assignable");
if (assignable) process.env.LC_LAB_MEMBER_ACCESS_ASSIGNABLE = "1";
if (legacy) process.env.LC_LAB_MEMBER_ACCESS_LEGACY = "1";
const runDir = join("test-results", "member-access-" + Date.now());
console.log("Member access screenshots: "+runDir);
await mkdir(runDir,{recursive:true});
const lab = await startLabServer();
const browser = await chromium.launch({headless:true,args:["--disable-background-networking","--no-pings","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
try {
    for (const touch of legacy || assignable ? [false] : [false,true]) {
        const context = await browser.newContext({viewport:touch?{width:390,height:844}:{width:1440,height:900},hasTouch:touch,serviceWorkers:"block"});
        await context.route("**/*", route => new URL(route.request().url()).origin===lab.origin ? route.continue() : route.abort());
        await context.routeWebSocket("**/*",route=>route.url().startsWith("ws://127.0.0.1:"+lab.port+"/")?route.connectToServer():route.close());
        const page = await context.newPage();
        page.setDefaultTimeout(25000);
        page.on("pageerror",error=>console.error("[page]",error.message));
        page.on("console",message=>{ if(message.type()==="error") console.error("[browser]",message.text().slice(0,500)); });
        page.on("response",response=>{ if(response.status()>=400 && new URL(response.url()).origin===lab.origin) console.error("[http]",response.status(),new URL(response.url()).pathname); });
        const reset = async profile => {
            await page.goto(lab.origin+"/__lab");
            await page.getByRole("button",{name:profile==="officer"?/Rowan/:/Mira/}).click();
            await page.getByRole("heading",{name:"Locutus",exact:true}).waitFor({timeout:65000});
            await page.getByText("Copper Coast | Alliance",{exact:true}).first().waitFor();
        };
        const goMembers = async () => {
            const link = page.getByRole("link",{name:"Members & applicants",exact:true}).first();
            if (!await link.isVisible()) {
                const ia=page.getByRole("button",{name:"Internal Affairs",exact:true}).first();
                if (!await ia.isVisible()) {
                    const tools=page.getByRole("button",{name:"Browse tools",exact:true}).first();
                    if (await tools.isVisible()) { await tools.click(); await ia.waitFor({state:"visible"}); }
                }
                if (await ia.isVisible()) await ia.click();
            }
            if (!await link.isVisible()) { console.log("Navigation controls:", (await page.locator("body").innerText()).slice(0,2200)); await shot("navigation"); }
            await link.click();
            await page.getByRole("heading",{name:"Members & applicants",exact:true}).waitFor();
        };
        const shot = name => page.screenshot({path:join(runDir,(touch?"touch-":"desktop-")+name+".png")});
        const selection = page.getByRole("checkbox",{name:"Select Alder Reach",exact:true});
        const selectedActions = page.getByRole("dialog",{name:"1 selected · Actions",exact:true});
        const openSelectedAccess = async () => {
            await page.getByRole("button",{name:"Actions for selected nations",exact:true}).click();
            await selectedActions.getByRole("button",{name:"Discord access",exact:true}).click();
        };
        const closeSelectedAccess = async modal => {
            await modal.getByRole("button",{name:"Close",exact:true}).click();
            if (await selectedActions.isVisible()) {
                await selectedActions.getByRole("button",{name:"Close",exact:true}).click();
            }
        };
        const checkReceipt = async (modal, receipt) => {
            const disclosure = modal.getByText("Command receipt",{exact:true});
            await disclosure.waitFor();
            const text = modal.locator("details").filter({has:page.getByText("Command receipt",{exact:true})}).getByText(receipt,{exact:true});
            assert.equal(await text.isVisible(),false);
            await disclosure.click();
            await text.waitFor({state:"visible"});
            await disclosure.click();
        };
        try {
        await reset("officer");
        await goMembers();
        if (assignable) {
            await page.getByRole("button",{name:"Find Discord user",exact:true}).click();
            const known=page.getByRole("dialog",{name:"Discord access",exact:true});
            await known.getByRole("combobox").first().fill("Unlinked Cedar");
            await page.getByText("Unlinked Cedar",{exact:true}).last().click();
            await known.getByRole("button",{name:"Inspect member",exact:true}).click();
            await known.getByText("Change assignable role",{exact:true}).waitFor();
            const picker=known.getByRole("group",{name:"Discord role"}).getByRole("combobox");
            await picker.fill("Recruit");
            await page.getByRole("option",{name:"Recruit",exact:true}).click();
            await known.getByText("Absent",{exact:true}).waitFor();
            await known.getByRole("button",{name:"Review",exact:true}).click();
            const direct=page.waitForRequest(r=>decodeURIComponent(new URL(r.url()).pathname).endsWith("/sse/self add"));
            await known.getByRole("button",{name:"Confirm add",exact:true}).click();
            const supplied = new URL((await direct).url()).searchParams;
            assert.equal(supplied.get("member"),"900000000000000203");
            assert.equal(supplied.get("addRole"),"900000000000000403");
            await known.getByText("Pending",{exact:true}).waitFor();
            await checkReceipt(known,"Added R:Recruit(900000000000000403) to M:Unlinked Cedar(900000000000000203)");
            await page.waitForTimeout(2700);
            await known.getByRole("button",{name:"Check role again",exact:true}).click();
            await known.getByText("Added",{exact:true}).waitFor();
            await shot("assignable-only");
            await context.close();
            continue;
        }
        await selection.check();
        await openSelectedAccess();
        const modal=page.getByRole("dialog",{name:"Alder Reach · Discord access"});
        await modal.getByRole("link",{name:"Mira",exact:true}).waitFor();
        assert.equal(await modal.getByRole("link",{name:"Mira",exact:true}).getAttribute("href"),"https://discord.com/users/900000000000000201");
        await modal.getByRole("button",{name:"Preview changes",exact:true}).click();
        await modal.getByText("@Alliance member",{exact:true}).waitFor();
        await shot("registered-mismatch");
        const pick=modal.getByRole("group",{name:"Discord role"}).getByRole("combobox");
        await pick.fill("Alliance member");
        await page.getByText("Alliance member",{exact:true}).last().click();
        await modal.getByText("Absent",{exact:true}).waitFor();
        await modal.getByRole("button",{name:"Review",exact:true}).click();
        assert.ok(!(await modal.innerText()).includes("900000000000000401"),"unique role should be identified by its name");
        await shot("review");
        const request=page.waitForRequest(r=>decodeURIComponent(new URL(r.url()).pathname).endsWith("/sse/role mask"));
        await modal.getByRole("button",{name:"Confirm add",exact:true}).click();
        const query=new URL((await request).url()).searchParams;
        assert.equal(query.get("members"),"<@900000000000000201>");
        assert.equal(query.get("role"),"900000000000000401");
        assert.equal(query.get("toggleMaskFromOthers"),"false");
        await modal.getByText("Pending",{exact:true}).waitFor();
        await checkReceipt(modal,"Mira: Added role to member");
        await shot("queued");
        await page.waitForTimeout(2700);
        await modal.getByRole("button",{name:"Check role again",exact:true}).click();
        await modal.getByText("Added",{exact:true}).waitFor();
        await shot("readback");
        await closeSelectedAccess(modal);
        assert.equal(await selection.isChecked(),true);
        await page.getByRole("button",{name:"Find Discord user",exact:true}).click();
        const known=page.getByRole("dialog",{name:"Discord access",exact:true});
        await known.getByRole("combobox").first().fill("Unlinked Cedar");
        await page.getByText("Unlinked Cedar",{exact:true}).last().click();
        await known.getByRole("button",{name:"Inspect member",exact:true}).click();
        await known.getByText("Not registered",{exact:true}).waitFor();
        await known.getByRole("button",{name:"Preview changes",exact:true}).click();
        await known.getByText("No changes",{exact:true}).waitFor();
        assert.equal(await known.getByText("Not registered",{exact:true}).count(),1);
        await shot("unmapped");
        // Duplicate names are not identities. Both options carry their exact ID.
        assert.equal(await known.locator("dl").getByRole("button",{name:"@Visitor",exact:true}).count(),0);
        const rolePicker=known.getByRole("group",{name:"Discord role"}).getByRole("combobox");
        await rolePicker.fill("Visitor");
        await page.getByRole("option",{name:"Visitor · 900000000000000404",exact:true}).click();
        await known.getByText("Absent",{exact:true}).waitFor();
        await known.getByRole("button",{name:"Review",exact:true}).click();
        assert.ok((await known.innerText()).includes("900000000000000404"),"duplicate role names need exact identity at review");
        await shot("unmapped-review");
        let direct=page.waitForRequest(r=>decodeURIComponent(new URL(r.url()).pathname).endsWith("/sse/role mask"));
        await known.getByRole("button",{name:"Confirm add",exact:true}).click();
        let supplied = new URL((await direct).url()).searchParams;
        assert.equal(supplied.get("members"),"<@900000000000000203>");
        assert.equal(supplied.get("role"),"900000000000000404");
        assert.equal(supplied.get("value"),"true");
        assert.equal(supplied.get("toggleMaskFromOthers"),"false");
        if (legacy) {
            await known.getByText("Unable to verify",{exact:true}).waitFor();
            await known.getByRole("alert").filter({hasText:"No registered nation found for this member"}).waitFor();
            await checkReceipt(known,"No registered nation found for this member");
            await shot("legacy-rejected");
        } else {
            await known.getByText("Pending",{exact:true}).waitFor();
            await checkReceipt(known,"Unlinked Cedar: Added role to member");
            await page.waitForTimeout(2700);
            await known.getByRole("button",{name:"Check role again",exact:true}).click();
            await known.getByText("Added",{exact:true}).waitFor();
            await shot("unmapped-readback");
            await known.getByRole("button",{name:"New change",exact:true}).click();
            await known.getByLabel("Role operation").selectOption("remove");
            await known.getByRole("button",{name:"Review",exact:true}).click();
            direct=page.waitForRequest(r=>decodeURIComponent(new URL(r.url()).pathname).endsWith("/sse/role mask"));
            await known.getByRole("button",{name:"Confirm remove",exact:true}).click();
            supplied = new URL((await direct).url()).searchParams;
            assert.equal(supplied.get("members"),"<@900000000000000203>");
            assert.equal(supplied.get("role"),"900000000000000404");
            assert.equal(supplied.get("value"),"false");
            assert.equal(supplied.get("toggleMaskFromOthers"),"false");
            await known.getByText("Pending",{exact:true}).waitFor();
            await checkReceipt(known,"Unlinked Cedar: Removed role from member");
            await page.waitForTimeout(2700);
            await known.getByRole("button",{name:"Check role again",exact:true}).click();
            await known.getByText("Removed",{exact:true}).waitFor();
            await known.getByRole("button",{name:"New change",exact:true}).click();
            assert.equal(await known.getByRole("button",{name:"Review",exact:true}).isDisabled(),true);
            await shot("unmapped-removal");
        }
        await known.getByRole("button",{name:"Close",exact:true}).click();
        await selection.uncheck();
        await page.getByRole("checkbox",{name:"Select Fern Crossing",exact:true}).check();
        await openSelectedAccess();
        const unregistered=page.getByRole("dialog",{name:"Fern Crossing · Discord access"});
        await unregistered.getByText("Nation isn't registered with Locutus",{exact:true}).waitFor();
        await shot("registration-handoff");
        if (!touch) {
            await closeSelectedAccess(unregistered);
            await page.getByRole("checkbox",{name:"Select Fern Crossing",exact:true}).uncheck();
            await page.getByRole("checkbox",{name:"Select Low Lantern",exact:true}).check();
            await openSelectedAccess();
            const partial=page.getByRole("dialog",{name:"Low Lantern · Discord access"});
            await partial.getByRole("button",{name:"Preview changes",exact:true}).click();
            await partial.getByRole("button",{name:"Apply current rules",exact:true}).click();
            await partial.getByText("Applied",{exact:true}).waitFor();
            await partial.getByText("Not confirmed",{exact:true}).waitFor();
            await partial.getByText(/Discord role hierarchy prevented removal/).waitFor();
            await partial.locator("dl").getByText("@Alliance member",{exact:true}).waitFor();
            await partial.locator("dl").getByText("@Visitor",{exact:true}).waitFor();
            await shot("autorole-partial");
            await closeSelectedAccess(partial);
        }
        await reset("member");
        await goMembers();
        await page.getByRole("button",{name:"Find Discord user",exact:true}).click();
        await page.getByText("Requires role management or internal affairs permission.",{exact:true}).waitFor();
        } catch (error) { await shot("failure"); console.error((await page.locator("body").innerText()).slice(0,2800)); throw error; }
        await context.close();
    }
    console.log("PASS "+(assignable ? "non-mask assignable role and readback" : legacy ? "legacy rejection, linked mask and neighboring access" : "registered and unmapped mask, exact duplicate-role selection, queued readback, registration handoff, partial autorole and permission denial")+"; screenshots "+runDir);
} finally { await browser.close(); await lab.close(); }
