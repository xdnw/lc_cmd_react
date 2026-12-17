import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pack } from "msgpackr";
import type { WebTarget } from "@/lib/apitypes";
import WarFinderResults, { finderMetric, finderProtection, metricText, adaptFinderRows } from "./WarFinderResults";

vi.mock("@/components/layout/DialogContext", () => ({useDialog: () => ({showDialog: vi.fn()})}));
vi.mock("./FinderNationInspect", () => ({ default: ({ id, nation }: { id: number; nation: string }) => <button aria-label={"Inspect " + nation} data-subject={id}>{nation}</button> }));
vi.mock("@/components/cmd/AttackEstimateButton", () => ({ default: ({ actor, enemy }: { actor: WebTarget; enemy: WebTarget }) => <button>Estimate {actor.id} vs {enemy.id}</button> }));
vi.mock("@/components/cmd/CommandLauncherButton", () => ({ default: ({ initialValues, children, "aria-label": label }: { initialValues: Record<string, string>; children: React.ReactNode; "aria-label"?: string }) => <button aria-label={label} data-subject={initialValues.nation ?? initialValues.targets}>{children}</button> }));

function nation(id: number, name: string, values: Partial<WebTarget> = {}): WebTarget {
    return { id, nation: name, alliance_id: 0, alliance: "", avg_infra: 1200, cities: 10, soldier: 1000, tank: 10, aircraft: 50, ship: 5, missile: 0, nuke: 0, spies: 10, position: 0, active_ms: Date.now() - 3600000, color_id: 0, beige_turns: 0, vm_turns: 0, off: 0, def: 0, score: 1200, expected: 1200, actual: 2000000, strength: 1.3, ...values };
}
const self = nation(1, "Actor");
const enemy = nation(2, "Target");
const beige = nation(3, "Protected", { beige_turns: 6 });
const full = nation(4, "Occupied", { def: 3 });
const data = { self, targets: [self, enemy, beige, full], include_strength: true };

describe("finder result semantics", () => {
    it("does not claim the war priority heuristic is money or strength", () => {
        const metric = finderMetric("war", {});
        expect(metric.primary.label).toBe("Login by reset");
        expect(metricText(metric.primary, enemy[metric.primary.field])).toBe("1.3%");
        expect(metricText(metric.secondary!, enemy[metric.secondary!.field])).toBe("$2M");
        expect(metric.secondary!.label).toBe("Est. loot");
        expect(metricText(metric.primary, NaN)).toBe("—");
        expect(finderMetric("war", {}, false).primary.field).toBe("actual");
    });
    it("renders damage objectives with their own units and fractional hits", () => {
        expect(metricText(finderMetric("damage", {}).primary, enemy.expected)).toBe("$1.2K");
        const metric = finderMetric("damage", {targetCityMax:"True"});
        expect(metricText(metric.primary, enemy[metric.primary.field])).toBe("1,200");
        expect(metricText(metric.secondary!, enemy[metric.secondary!.field])).toBe("1.3");
        expect(metric.secondary!.label).not.toMatch(/%/);
        expect(finderMetric("damage", {targetMeanInfra:"True"}).primary.label).toBe("Avg. infra");
    });
    it("separates net and gross raid estimates and relative threats", () => {
        expect(metricText(finderMetric("raid", {}).primary, enemy.expected)).toBe("$1.2K");
        expect(metricText(finderMetric("raid", {}).secondary!, enemy.actual)).toBe("$2M");
        expect(metricText(finderMetric("unprotected", {}).primary, enemy.strength)).toBe("1.3%");
    });
    it("uses reward units and independent bounty totals and counts in the native grid", async () => {
        const treasure = nation(2,"Holder",{expected:7,actual:7,strength:2});
        const treasureRows = adaptFinderRows([treasure],"treasure",{},true,Date.now());
        expect(treasureRows.columns.slice(0,5).map(c=>c.title)).toEqual(["Nation","Free D","Beige/VM","Treasure %","Treasures"]);
        expect(metricText(finderMetric("treasure",{}).primary,7)).toBe("7%");
        const [slots, protection] = treasureRows.columns.slice(1,3);
        const cell = (column: typeof slots) => column.cell!(treasureRows.rows[0][column.index], {row:treasureRows.rows[0],rowIdx:0,rowId:treasure.id,column,columnKey:column.key!});
        expect(cell(slots)).toMatchObject({view:{kind:"number",text:"3/3"},sortValue:3,exportText:"3"});
        expect(cell(protection)).toMatchObject({view:{kind:"text",text:"None",tone:"muted"},inspectText:"Not beige · Not in VM"});
        const bounty = nation(2,"Large bounty",{expected:15000000,actual:22000000,strength:3});
        const other = nation(3,"Higher total",{expected:12000000,actual:31000000,strength:4});
        const model = adaptFinderRows([bounty,other],"bounty",{},true,Date.now());
        expect(model.columns.slice(3,6).map(c=>c.title)).toEqual(["Max by type","Total bounty","Bounties"]);
        expect(model.columns.slice(3,6).map(c=>model.rows[0][c.index])).toEqual([15000000,22000000,3]);
        expect(model.columns.slice(3,6).map(c=>model.rows[1][c.index])).toEqual([12000000,31000000,4]);
        render(<WarFinderResults output={{self,targets:[bounty,other],include_strength:true}} endpoint="bounty" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false}/>);
        await screen.findByTitle("Select Large bounty");
        expect(within(screen.getAllByRole("row")[1]).getByText("$15M")).toBeTruthy();
        expect(within(screen.getAllByRole("row")[1]).getByText("$22M")).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:"Total bounty"}));
        await waitFor(()=>expect(within(screen.getAllByRole("row")[1]).getByTitle("Select Higher total")).toBeTruthy());
        fireEvent.click(screen.getByTitle("Select Higher total"));
        expect(await screen.findByRole("button",{name:"Estimate 1 vs 3"})).toBeTruthy();
    });
    it("uses actual VM protection for treasure holders and retains target inspection", async () => {
        const vacation = nation(5, "Vacation holder", { vm_turns: 24 });
        render(<WarFinderResults output={{...data, targets:[enemy,vacation]}} endpoint="treasure" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false}/>);
        fireEvent.click(await screen.findByTitle("Select Target"));
        expect(screen.getByRole("link",{name:/open declaration/i}).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/declare/id=2");
        fireEvent.click(await screen.findByTitle("Select Vacation holder"));
        expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull();
        expect((await screen.findByRole("link",{name:"Nation in P&W: Vacation holder"})).getAttribute("href")).toBe("https://politicsandwar.com/nation/id=5");
        expect(screen.getByRole("button",{name:"Estimate 1 vs 5"})).toBeTruthy();
    });
    it("adapts materialized values without treating estimates as strings or missing values as zero", async () => {
        const targets = [nation(2, "High", {expected: 2147483647, actual: 5000}), nation(3, "Small", {expected: 9000, actual: 10000}), nation(4, "Unknown", {expected: NaN, actual: 0})];
        const model = adaptFinderRows(targets, "raid", {}, false, Date.now());
        expect(model.rows.map(row => row[0])).toEqual([2,3,4]);
        const primary = model.columns.find(c=>c.title==="Est. profit")!;
        expect(model.rows.map(row => row[primary.index])).toEqual([2147483647,9000,null]);
        const cell = (i:number) => primary.cell!(model.rows[i][primary.index], {row:model.rows[i], rowIdx:i, rowId:targets[i].id, column:primary, columnKey:"primary"});
        expect(cell(0)).toMatchObject({sortValue:2147483647, exportText:">=2147483647", view:{kind:"money",value:2147483647}});
        expect(cell(2)).toMatchObject({sortValue:null, exportText:"",view:{kind:"empty"}});
        render(<WarFinderResults output={{self,targets,include_strength:false}} endpoint="raid" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false} />);
        await screen.findByTitle("Select High");
        const first = () => within(screen.getAllByRole("row")[1]);
        expect(first().getByTitle("Select High")).toBeTruthy();
        fireEvent.click(screen.getByRole("button",{name:"Est. profit"}));
        fireEvent.click(await screen.findByRole("button",{name:/Est. profit.*↓/}));
        await waitFor(() => expect(first().getByTitle("Select Small")).toBeTruthy());
        const sortedRows = screen.getAllByRole("row");
        expect(within(sortedRows[sortedRows.length - 1]).getByTitle("Select Unknown")).toBeTruthy();
    });
    it("uses returned protection, not the search VM limit, and refuses unknown VM", async () => {
        const unknown = nation(5, "Missing VM");
        Reflect.deleteProperty(unknown, "vm_turns");
        const vacation = nation(6, "In VM", {vm_turns:24});
        const props = {endpoint:"raid", args:{vm_turns:"24"}, ownNationId:1, hasGuild:true, reload:vi.fn(), isRefetching:false};
        const {rerender} = render(<WarFinderResults output={{...data,targets:[enemy,unknown,vacation]}} {...props} />);
        fireEvent.click(await screen.findByTitle("Select Target"));
        expect(screen.getByRole("link",{name:/open declaration/i})).toBeTruthy();
        fireEvent.click(await screen.findByTitle("Select Missing VM"));
        expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull();
        fireEvent.click(await screen.findByTitle("Select In VM"));
        expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull();
        rerender(<WarFinderResults output={{...data,self:{...self,vm_turns:24},targets:[enemy]}} {...props} />);
        fireEvent.click(await screen.findByTitle("Select Target"));
        expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull();
    });
    it("filters and sorts the returned population without changing target identity", async () => {
        render(<WarFinderResults output={data} endpoint="war" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false} />);
        fireEvent.change(screen.getByRole("textbox",{name:"Filter returned targets"}),{target:{value:"occupied"}});
        await waitFor(() => expect(screen.queryByRole("button",{name:"Show details for 2"})).toBeNull());
        fireEvent.click(await screen.findByRole("button",{name:"Cities"}));
        fireEvent.click(await screen.findByRole("button",{name:"Show details for 4"}));
        expect(await screen.findByRole("button",{name:"Estimate 1 vs 4"})).toBeTruthy();
        expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull();
    });
    it("keeps the returned filter clearable when a refresh leaves one nonmatching target", async () => {
        const props = { endpoint:"raid", args:{}, ownNationId:1, hasGuild:true, reload:vi.fn(), isRefetching:false };
        const { rerender } = render(<WarFinderResults {...props} output={data} />);
        await screen.findByTitle("Select Target");
        fireEvent.change(screen.getByRole("textbox",{name:"Filter returned targets"}),{target:{value:"occupied"}});
        await screen.findByTitle("Select Occupied");
        rerender(<WarFinderResults {...props} output={{...data, targets:[enemy]}} />);
        await waitFor(() => expect(screen.queryByTitle("Select Occupied")).toBeNull());
        const filter = screen.getByRole("textbox",{name:"Filter returned targets"});
        expect((filter as HTMLInputElement).value).toBe("occupied");
        fireEvent.change(filter,{target:{value:""}});
        expect(await screen.findByTitle("Select Target")).toBeTruthy();
    });
    it("keeps the acting nation separate and provides contextual handoffs from target selection", async () => {
        const { rerender } = render(<WarFinderResults output={data} endpoint="war" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false} />);
        expect(screen.queryByTitle("Select Actor")).toBeNull();
        fireEvent.click(await screen.findByTitle("Select Target"));
        const decision = await screen.findByRole("region", {name:"Target decision: Target"});
        expect(within(decision).getByRole("rowheader",{name:"You"})).toBeTruthy();
        expect(within(decision).getByRole("rowheader",{name:"Target"})).toBeTruthy();
        expect(within(decision).getByRole("link", {name:"Nation in P&W: Target"}).getAttribute("href")).toBe("https://politicsandwar.com/nation/id=2");
        expect(within(decision).getByRole("button",{name:"Inspect Target"}).getAttribute("data-subject")).toBe("2");
        expect(within(decision).getByRole("link",{name:/open declaration/i}).getAttribute("href")).toBe("https://politicsandwar.com/nation/war/declare/id=2");
        expect(within(decision).getByRole("button", {name:"Check DNR"})).toBeTruthy();
        expect(within(decision).getByRole("button", {name:"Estimate 1 vs 2"})).toBeTruthy();
        fireEvent.click(await screen.findByTitle("Select Protected"));
        await waitFor(() => expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull());
        expect((await screen.findByRole("button", {name:/set beige reminder/i})).getAttribute("data-subject")).toBe("nation:3");
        expect(screen.getByRole("link", {name:"Nation in P&W: Protected"}).getAttribute("href")).toBe("https://politicsandwar.com/nation/id=3");
        expect(screen.queryByRole("region", {name:"Target decision: Target"})).toBeNull();
        rerender(<WarFinderResults output={data} endpoint="war" args={{}} ownNationId={9} hasGuild={false} reload={vi.fn()} isRefetching={false} />);
        fireEvent.click(await screen.findByTitle("Select Target"));
        expect((await screen.findByRole("rowheader",{name:"Actor"}))).toBeTruthy();
        expect(screen.queryByRole("link",{name:/open declaration/i})).toBeNull();
        expect(screen.queryByRole("button",{name:"Check DNR"})).toBeNull();
        expect(screen.queryByRole("button",{name:"Set beige reminder"})).toBeNull();
    });

    it("prioritizes slots, protection and intent metric; sorts numeric slots independently", async () => {
        const rows = [enemy, beige, full, nation(5, "Unknown slots", {def:NaN}), nation(6,"Part occupied",{def:2})];
        const model = adaptFinderRows(rows, "raid", {}, true, Date.now());
        expect(model.columns.slice(0,4).map(c=>c.title)).toEqual(["Nation","Free D","Beige/VM","Est. profit"]);
        expect(model.columns.map(c=>c.title)).toEqual(expect.arrayContaining(["Est. loot","Alliance","Soldiers","Aircraft","Rank"]));
        const [slots, status] = model.columns.slice(1,3);
        const cell = (column: typeof slots, i:number) => column.cell!(model.rows[i][column.index], {row:model.rows[i], rowIdx:i, rowId:rows[i].id, column, columnKey:column.key!});
        expect(cell(slots,0)).toMatchObject({view:{kind:"number",text:"3/3"},sortValue:3});
        expect(cell(slots,1)).toMatchObject({view:{kind:"number",text:"3/3"},sortValue:3});
        expect(cell(status,1)).toMatchObject({view:{kind:"badge",text:"Beige 6t",tone:"warning"},inspectText:"Beige · 6 turns · Not in VM"});
        expect(cell(slots,2)).toMatchObject({view:{kind:"number",text:"0/3",tone:"danger"},sortValue:0});
        expect(cell(status,2)).toMatchObject({view:{kind:"text",text:"None"}});
        expect(cell(slots,3)).toMatchObject({view:{kind:"text",text:"?"},sortValue:null});
        expect(cell(status,3)).toMatchObject({view:{kind:"text",text:"None"}});
        expect(cell(slots,4)).toMatchObject({sortValue:1});
        render(<WarFinderResults output={{self,targets:rows,include_strength:true}} endpoint="raid" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false}/>);
        await screen.findByTitle("Select Target");
        fireEvent.click(screen.getByRole("button",{name:"Free D"}));
        fireEvent.click(await screen.findByRole("button",{name:/Free D.*↓/}));
        await waitFor(()=>expect(within(screen.getAllByRole("row")[1]).getByTitle("Select Occupied")).toBeTruthy());
    });

    it("distinguishes actual VM duration, simultaneous protection, and missing facts without changing slots", () => {
        expect(finderProtection({...enemy, color_id:1})).toMatchObject({slots:3, status:"Beige", beige:true, vmTurns:0});
        expect(finderProtection({...enemy, color_id:-1})).toMatchObject({slots:3, status:"Unknown", beigeKnown:false});
        expect(finderProtection({...enemy, beige_turns:NaN})).toMatchObject({slots:3, status:"Unknown"});
        expect(finderProtection({...enemy, def:3, vm_turns:24})).toMatchObject({slots:0, status:"VM 24t", sortProtection:24, protected:true});
        expect(finderProtection({...enemy, def:-1, vm_turns:NaN})).toMatchObject({slots:null, status:"VM ?", sortProtection:null});
        expect(finderProtection(enemy)).toMatchObject({slots:3,status:"None",vmTurns:0,sortProtection:0});
        expect(finderProtection({...beige, vm_turns:24})).toMatchObject({status:"B+VM",detail:"Beige · 6 turns · VM · 24 turns",sortProtection:24,protected:true});
        const model = adaptFinderRows([{...enemy,vm_turns:24}], "treasure", {}, true, Date.now());
        const column = model.columns.find(c=>c.key==="protection")!;
        expect(column.cell!(model.rows[0][column.index], {row:model.rows[0],rowIdx:0,rowId:enemy.id,column,columnKey:"protection"})).toMatchObject({
            view:{kind:"badge",text:"VM 24t",tone:"warning"},sortValue:24,inspectText:"Not beige · VM · 24 turns",
        });
    });

    it("requests a DNR answer only on demand for the selected target and retires it on another selection", async () => {
        function response(message: object) {
            const payload = pack(message);
            const bytes = new Uint8Array(4 + payload.length);
            new DataView(bytes.buffer).setUint32(0, payload.length, false);
            bytes.set(payload, 4);
            return new Response(bytes);
        }
        const fetchMock = vi.fn<(url:string)=>Promise<Response>>()
            .mockResolvedValueOnce(response({content:"**do NOT raid Target** — Guild rule"}))
            .mockResolvedValueOnce(response({error:"Not permitted in this server"}));
        vi.stubGlobal("fetch", fetchMock);
        render(<WarFinderResults output={data} endpoint="raid" args={{}} ownNationId={1} hasGuild reload={vi.fn()} isRefetching={false} />);
        expect(fetchMock).not.toHaveBeenCalled();
        fireEvent.click(await screen.findByTitle("Select Target"));
        expect(fetchMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button",{name:"Check DNR"}));
        const decision = await screen.findByRole("region",{name:"Target decision: Target"});
        expect(await within(decision).findByText(/do NOT raid Target/)).toBeTruthy();
        const requested = new URL(fetchMock.mock.calls[0][0]);
        expect(decodeURIComponent(requested.pathname).endsWith("/sse/war dnr")).toBe(true);
        expect([...requested.searchParams.entries()]).toEqual([["nation","nation:2"]]);
        fireEvent.click(screen.getByTitle("Select Protected"));
        expect(screen.queryByText(/do NOT raid Target/)).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        fireEvent.click(await screen.findByRole("button",{name:"Check DNR"}));
        expect((await screen.findByRole("alert")).textContent).toContain("Not permitted in this server");
        expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get("nation")).toBe("nation:3");
    });
});

afterEach(() => vi.unstubAllGlobals());
