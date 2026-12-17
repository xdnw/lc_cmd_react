import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { CompactSegmentedControl } from "./compact-segmented-control";
import { Select } from "./select";

describe("shared control interactions", () => {
  it("navigates tabs from focus, skips disabled tabs, wraps, and preserves force-mounted drafts", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Activity">
          <TabsTrigger value="a">Overview</TabsTrigger>
          <TabsTrigger value="b" disabled>Unavailable</TabsTrigger>
          <div><TabsTrigger value="c">Wars</TabsTrigger><button type="button">Close wars</button></div>
        </TabsList>
        <TabsContent value="a" forceMount><input aria-label="Draft" defaultValue="initial" /></TabsContent>
        <TabsContent value="c">Current wars</TabsContent>
      </Tabs>,
    );
    const overview = screen.getByRole("tab", { name: "Overview" });
    const wars = screen.getByRole("tab", { name: "Wars" });
    fireEvent.change(screen.getByRole("textbox", { name: "Draft" }), { target: { value: "edited" } });
    overview.focus();
    fireEvent.keyDown(overview, { key: "ArrowRight" });
    expect(document.activeElement).toBe(wars);
    expect(wars.getAttribute("aria-selected")).toBe("true");
    expect(wars.tabIndex).toBe(0);
    expect(overview.tabIndex).toBe(-1);
    expect(screen.getByRole("tabpanel").id).toBe(wars.getAttribute("aria-controls"));
    const close = screen.getByRole("button", { name: "Close wars" });
    close.focus();
    fireEvent.keyDown(close, { key: "Home" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(wars, { key: "ArrowRight" });
    expect(document.activeElement).toBe(overview);
    expect((screen.getByRole("textbox", { name: "Draft" }) as HTMLInputElement).value).toBe("edited");
    fireEvent.keyDown(overview, { key: "End" });
    expect(document.activeElement).toBe(wars);
    fireEvent.keyDown(wars, { key: "Home" });
    expect(document.activeElement).toBe(overview);
  });

  it("respects updated callbacks and disabled state without implicitly changing a controlled value", () => {
    const onChange = vi.fn();
    const initialClick = vi.fn();
    const nextClick = vi.fn();
    const tree = (disabled: boolean, onClick: () => void) => (
      <Tabs value="a" onValueChange={onChange}>
        <TabsList>
          <TabsTrigger value="a" disabled={disabled}>A</TabsTrigger>
          <TabsTrigger value="b" onClick={onClick}>B</TabsTrigger>
        </TabsList>
      </Tabs>
    );
    const { rerender } = render(tree(false, initialClick));
    rerender(tree(true, nextClick));
    const b = screen.getByRole("tab", { name: "B" });
    expect(b.tabIndex).toBe(0);
    fireEvent.click(b);
    expect(initialClick).not.toHaveBeenCalled();
    expect(nextClick).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("b");
    expect(b.getAttribute("aria-selected")).toBe("false");
  });

  it("does not double-handle a consumer's prevented key", () => {
    const onChange = vi.fn();
    render(<Tabs value="a" onValueChange={onChange}>
      <TabsList onKeyDown={event => event.preventDefault()}>
        <TabsTrigger value="a">A</TabsTrigger><TabsTrigger value="b">B</TabsTrigger>
      </TabsList>
    </Tabs>);
    fireEvent.keyDown(screen.getByRole("tab", { name: "A" }), { key: "ArrowRight" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps exclusive choices and native selects as choices, not tabs or commands", () => {
    function Choices() {
      const [mode, setMode] = useState("all");
      return <>
        <CompactSegmentedControl ariaLabel="Visibility" value={mode} onChange={setMode} options={[
          { value: "all", label: "All" }, { value: "current", label: "Current" },
        ]} />
        <Select aria-label="Visibility fallback" value={mode} onChange={event => setMode(event.target.value)}>
          <option value="all">All</option><option value="current">Current</option>
        </Select>
      </>;
    }
    render(<Choices />);
    const all = screen.getByRole("radio", { name: "All" });
    const current = screen.getByRole("radio", { name: "Current" });
    const select = screen.getByRole("combobox");
    fireEvent.keyDown(all, { key: "ArrowRight" });
    expect(current.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(current);
    expect((select as HTMLSelectElement).value).toBe("current");
    fireEvent.change(select, { target: { value: "all" } });
    expect(all.getAttribute("aria-checked")).toBe("true");
  });
});
