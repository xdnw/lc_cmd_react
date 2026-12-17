import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui/tooltip";
import { COMMAND_SINGLE_LINE_ENTRY_ATTR } from "./commandKeyboard";
import CityBuildInput from "./CityBuildInput";

function renderInput(initialValue = "", setOutputValue = vi.fn()) {
    render(<TooltipProvider><CityBuildInput argName="cityBuild" initialValue={initialValue} setOutputValue={setOutputValue} /></TooltipProvider>);
    return setOutputValue;
}

describe("CityBuildInput", () => {
    it("starts with a city reference or deliberate import, not phantom improvements", () => {
        const setOutputValue = renderInput(undefined as unknown as string);
        const city = screen.getByLabelText("City ID or link") as HTMLInputElement;
        expect(city.value).toBe("");
        expect(city.getAttribute(COMMAND_SINGLE_LINE_ENTRY_ATTR)).toBe("true");
        expect(screen.queryByLabelText("Bank")).toBeNull();
        expect(setOutputValue).not.toHaveBeenCalled();
        fireEvent.change(city, { target: { value: "123" } });
        expect(setOutputValue).toHaveBeenLastCalledWith("cityBuild", "city/id=123");
    });

    it("imports full builds and edits actual grouped counts without carrying a city reference", () => {
        const setOutputValue = renderInput("city/id=123");
        fireEvent.click(screen.getByRole("button", { name: "Paste build" }));
        fireEvent.change(screen.getByLabelText("Paste build JSON or city reference"), {
            target: { value: '{"infra_needed":1500,"imp_total":2,"imp_nuclearpower":1,"imp_bank":1}' },
        });
        fireEvent.click(screen.getByRole("button", { name: "Import" }));
        expect(screen.queryByLabelText("City ID or link")).toBeNull();
        expect((screen.getByLabelText("Bank") as HTMLInputElement).value).toBe("1");
        fireEvent.change(screen.getByLabelText("Bank"), { target: { value: "3" } });
        expect(setOutputValue).toHaveBeenLastCalledWith("cityBuild", "{infra_needed:1500,imp_bank:3,imp_nuclearpower:1}");
        expect(screen.getByText(/4 improvements · 200 minimum infra/)).toBeTruthy();
        expect(screen.getByLabelText("Bank").getAttribute(COMMAND_SINGLE_LINE_ENTRY_ATTR)).toBe("true");
        fireEvent.paste(screen.getByLabelText("Bank"), { clipboardData: { getData: () => "4" } });
        expect(screen.queryByLabelText("City ID or link")).toBeNull();
    });

    it("does not send a city-looking invalid link to the permissive backend parser", () => {
        const output = renderInput("city/id=123");
        fireEvent.change(screen.getByLabelText("City ID or link"), { target: { value: "https://wrong.example/city/id=999" } });
        expect(output).toHaveBeenLastCalledWith("cityBuild", "invalid city reference");
    });

    it("keeps city changes sparse including explicit zero and clearing a value", () => {
        const output = renderInput("city/id=123");
        fireEvent.click(screen.getByRole("button", { name: "Modify city build" }));
        expect(screen.queryByText(/Older Locutus versions/)).toBeNull();
        expect(screen.getByLabelText("Bank").getAttribute("placeholder")).toBe("Keep");
        fireEvent.change(screen.getByLabelText("Bank"), { target: { value: "0" } });
        expect(output).toHaveBeenLastCalledWith("cityBuild", "city/id=123{imp_bank:0}");
        expect(screen.getByText(/Older Locutus versions/)).toBeTruthy();
        fireEvent.change(screen.getByLabelText("Bank"), { target: { value: "" } });
        expect(output).toHaveBeenLastCalledWith("cityBuild", "city/id=123");
        fireEvent.change(screen.getByLabelText("Farm"), { target: { value: "4" } });
        fireEvent.click(screen.getByRole("button", { name: "Reset changes" }));
        expect(output).toHaveBeenLastCalledWith("cityBuild", "city/id=123");
    });
});
