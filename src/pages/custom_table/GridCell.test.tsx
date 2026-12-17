import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataTable, type ConfigColumns } from "./DataTable";
import { createInMemoryDataTableModel } from "./inMemoryTableModel";
import { createWebTableColumnsInfo } from "./legacyTableAdapter";
import { createConfigColumnCellModel } from "./legacyRendererNormalization";
import { safeCellHref } from "./GridCell";

describe("shared comparison cells", () => {
    it("aligns typed metrics and headers, preserves exact inspect and copy, and binds only registered actions", async () => {
        const invoke = vi.fn();
        const columns: ConfigColumns[] = [
            {index: 0, title: "Name", pinIdentity: true},
            {index: 1, title: "Loot", cell: () => ({view: {kind: "money", text: "$2.1M", value: 2100123}, sortValue: 2100123, inspectText: "2,100,123", copyText: "2100123", exportText: "2100123"})},
            {index: 2, title: "Status", cell: () => ({view: {kind: "badge", text: "Beige", tone: "warning"}})},
            {index: 3, title: "Game", cell: () => ({view: {kind: "link", text: "Open nation", href: "https://politicsandwar.com/nation/id=42", external: true}})},
            {index: 4, title: "Action", onCellAction: invoke, cell: () => ({view: {kind: "action", text: "Review", actionId: "review", args:{nation:42}}})},
            {index: 5, title: "Unavailable", cell: () => ({view: {kind: "action", text: "Not configured", actionId: "not-configured"}})},
        ];
        const model = createInMemoryDataTableModel({columnsInfo: columns, data: [["Target",2100123,"Beige",null,null,null]], getRowId: () => 42});
        render(<DataTable table={{current:null}} model={model} searchSet={new Set()} setColumns={vi.fn()} setSort={vi.fn()} showIndexColumn={false}/>);
        const loot = await screen.findByRole("button",{name:"$2.1M"});
        expect(loot.closest("td")?.className).toContain("text-right");
        expect(screen.getByRole("columnheader",{name:"Loot"}).className).toContain("text-right");
        expect(screen.getByText("Beige").className).toContain("text-amber");
        expect(screen.queryByRole("columnheader",{name:"More"})).toBeNull();
        const link = screen.getByRole("link",{name:"Open nation"});
        expect(link.getAttribute("href")).toBe("https://politicsandwar.com/nation/id=42");
        expect(link.getAttribute("target")).toBe("_blank");
        fireEvent.click(screen.getByRole("button",{name:"Review"}));
        expect(invoke).toHaveBeenCalledWith({kind:"action", text:"Review", actionId:"review", args:{nation:42}},42);
        expect((screen.getByRole("button",{name:"Not configured"}) as HTMLButtonElement).disabled).toBe(true);
        const writeText = vi.fn().mockResolvedValue(undefined);
        const original = Object.getOwnPropertyDescriptor(navigator,"clipboard");
        Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
        try {
            fireEvent.click(loot);
            const details = screen.getByRole("dialog",{name:"Loot"});
            expect(within(details).getByText("2,100,123")).toBeTruthy();
            fireEvent.click(within(details).getByRole("button",{name:"Copy value"}));
            await waitFor(() => expect(writeText).toHaveBeenCalledWith("2100123"));
        } finally {
            if (original) Object.defineProperty(navigator,"clipboard",original);
            else Reflect.deleteProperty(navigator,"clipboard");
        }
    });

    it("normalizes named backend renderers without altering raw sort, filter or export values", () => {
        const columns = createWebTableColumnsInfo({
            webTable:{cells:[["Date","Money","Nation"],[1700000000,1234,"[Target](<https://politicsandwar.com/nation/id=42>)"]],renderers:["time","money","normal"],errors:[]},
            requestedColumns:new Map([["{date}","Date"],["{money}","Money"],["{getmarkdownurl}","Nation"]]),
        });
        const row = [1700000000,1234,"[Target](<https://politicsandwar.com/nation/id=42>)"];
        const cells = columns.map((column,index) => createConfigColumnCellModel(row[index],{row,rowId:42,rowIdx:0,column,columnKey:String(index)}));
        expect(cells[0]).toMatchObject({view:{kind:"date",value:1700000000000},sortValue:1700000000,exportText:"1700000000"});
        expect(cells[1]).toMatchObject({view:{kind:"money",value:1234},sortValue:1234,exportText:"1234"});
        expect(cells[2]).toMatchObject({view:{kind:"link",text:"Target",href:"https://politicsandwar.com/nation/id=42",external:true},sortValue:row[2],exportText:row[2]});
        for (const href of ["javascript:alert(1)","//example.com","/\\example.com","https://u:p@example.com","data:text/html,foo"]) expect(safeCellHref(href)).toBeNull();
    });
});
