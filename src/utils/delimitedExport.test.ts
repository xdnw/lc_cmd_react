import { describe, expect, it, vi } from "vitest";
import { serializeDelimited } from "./delimitedExport";
import { downloadCells, ExportTypes } from "./StringUtil";

describe("shared delimited export", () => {
    it("retains cells, headers, raw numbers, booleans, and nulls while quoting CSV/TSV", () => {
        const rows = [["a,b", "a\tb", 'a"b', "a\r\nb", 0, -1e21, false, null]];
        expect(serializeDelimited(rows, ",")).toBe('"a,b",a\tb,"a""b","a\r\nb",0,-1e+21,false,');
        expect(serializeDelimited(rows, "\t")).toBe('a,b\t"a\tb"\t"a""b"\t"a\r\nb"\t0\t-1e+21\tfalse\t');
    });

    it("neutralizes formula-looking text without changing ordinary identities and numeric literals", () => {
        expect(serializeDelimited([["=SUM(1)", "+cmd", " \t@cmd", "-cmd", "-1000.5", "-1e+21", "North, Coast"]], ","))
            .toBe("'=SUM(1),'+cmd,' \t@cmd,'-cmd,-1000.5,-1e+21,\"North, Coast\"");
    });

    it("uses the actual TSV extension and downloads the same serialized data without a pseudo-header", async () => {
        const create = vi.fn(() => "blob:test");
        const revoke = vi.fn();
        const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
        const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
        Object.defineProperty(URL, "createObjectURL", { configurable: true, value: create });
        Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
        vi.useFakeTimers();
        let filename = "";
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
            filename = this.download;
        });
        try {
            await downloadCells([["Name", "Count"], ["A\tB", 42]], false, ExportTypes.TSV);
            expect(filename).toBe("data.tsv");
            const blob = create.mock.calls[0] as unknown as [Blob];
            expect(blob[0].type).toBe("text/tab-separated-values;charset=utf-8");
            expect(blob[0].size).toBe('Name\tCount\r\n"A\tB"\t42'.length);
            expect(revoke).not.toHaveBeenCalled();
            vi.runAllTimers();
            expect(revoke).toHaveBeenCalledWith("blob:test");
        } finally {
            click.mockRestore();
            vi.useRealTimers();
            if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate); else Reflect.deleteProperty(URL, "createObjectURL");
            if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke); else Reflect.deleteProperty(URL, "revokeObjectURL");
        }
    });
});
