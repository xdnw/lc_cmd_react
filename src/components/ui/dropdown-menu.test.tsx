import React, { useState } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";

import { Button } from "./button";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuCheckboxItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent,
} from "./dropdown-menu";

afterEach(cleanup);

describe("shared dropdown menu", () => {
  it("opens from the actual child button, moves focus without selecting, and activates exactly once", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn((event: React.MouseEvent<HTMLDivElement>) => event.currentTarget.dataset.action), onSelect = vi.fn(), disabled = vi.fn();
    render(<DropdownMenu>
      <DropdownMenuTrigger asChild><Button>Coalition tools</Button></DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={onSelect}>Export sheet</DropdownMenuItem>
        <DropdownMenuItem disabled onSelect={disabled}>Unavailable</DropdownMenuItem>
        <DropdownMenuItem data-action="refresh" onClick={onClick}>Refresh</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>);
    const trigger = screen.getByRole("button", { name: "Coalition tools" });
    expect(trigger.tagName).toBe("BUTTON");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard("{ArrowDown}");
    const first = await screen.findByRole("menuitem", { name: "Export sheet" });
    const last = screen.getByRole("menuitem", { name: "Refresh" });
    await waitFor(() => expect(document.activeElement).toBe(first));
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(last);
    await user.keyboard("{Home}");
    expect(document.activeElement).toBe(first);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(last);
    await user.keyboard("e");
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(onClick).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(disabled).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await user.keyboard("{ArrowDown}{End} ");
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveReturnedWith("refresh");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("respects the controlled owner and closes on Escape and outside interaction", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn(), onSelect = vi.fn(), outside = vi.fn();
    const view = (open: boolean) => <>
      <DropdownMenu open={open} onOpenChange={onChange}>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent><DropdownMenuItem onSelect={onSelect}>Copy</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>
      <button onClick={outside}>Outside</button>
    </>;
    const { rerender } = render(view(false));
    const trigger = screen.getByRole("button", { name: "Actions" });
    await user.click(trigger);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole("menu")).toBeNull();
    rerender(view(true));
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeTruthy();
    rerender(view(false));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await user.click(trigger);
    rerender(view(true));
    await user.click(screen.getByRole("button", { name: "Outside" }));
    expect(outside).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(onSelect).not.toHaveBeenCalled();
    rerender(view(false));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Outside" })));
  });

  it("keeps real check and radio state, including explicit keep-open selection", async () => {
    const user = userEvent.setup();
    function Example() {
      const [checked, setChecked] = useState(false);
      const [mode, setMode] = useState("csv");
      return <DropdownMenu>
        <DropdownMenuTrigger>Format</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked={checked} onCheckedChange={setChecked} onSelect={event => event.preventDefault()}>Headers</DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value={mode} onValueChange={setMode}>
            <DropdownMenuRadioItem value="csv">CSV</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="tsv">TSV</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>;
    }
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Format" });
    await user.tab();
    await user.keyboard("{ArrowDown}");
    const check = await screen.findByRole("menuitemcheckbox", { name: "Headers" });
    await waitFor(() => expect(document.activeElement).toBe(check));
    await user.keyboard("{ArrowDown}{ArrowUp}");
    expect(check.getAttribute("aria-checked")).toBe("false");
    await user.keyboard(" ");
    expect(check.getAttribute("aria-checked")).toBe("true");
    await user.keyboard("{End}{Enter}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await user.keyboard("{ArrowDown}");
    expect((await screen.findByRole("menuitemradio", { name: "TSV" })).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemcheckbox").getAttribute("aria-checked")).toBe("true");
  });

  it("opens nested submenus, returns to the parent item and selects the intended leaf", async () => {
    const user = userEvent.setup();
    const choose = vi.fn(), sibling = vi.fn();
    render(<DropdownMenu>
      <DropdownMenuTrigger>Tools</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Export</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Downloads</DropdownMenuSubTrigger>
              <DropdownMenuSubContent><DropdownMenuItem onSelect={choose}>CSV</DropdownMenuItem></DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={sibling}>Refresh</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>);
    await user.tab();
    await user.keyboard("{ArrowDown}");
    const parent = await screen.findByRole("menuitem", { name: "Export" });
    await waitFor(() => expect(document.activeElement).toBe(parent));
    await user.keyboard("{ArrowRight}");
    const nested = await screen.findByRole("menuitem", { name: "Downloads" });
    await waitFor(() => expect(document.activeElement).toBe(nested));
    await user.keyboard("{ArrowRight}");
    const leaf = await screen.findByRole("menuitem", { name: "CSV" });
    await waitFor(() => expect(document.activeElement).toBe(leaf));
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => expect(document.activeElement).toBe(nested));
    expect(choose).not.toHaveBeenCalled();
    await user.keyboard("{ArrowRight}");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "CSV" })));
    await user.keyboard("{Enter}");
    expect(choose).toHaveBeenCalledTimes(1);
    expect(sibling).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
  it("opens and selects a submenu by touch without hover or double activation", async () => {
    const user = userEvent.setup();
    const choose = vi.fn();
    render(<DropdownMenu>
      <DropdownMenuTrigger>More</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Formats</DropdownMenuSubTrigger>
          <DropdownMenuSubContent><DropdownMenuItem onSelect={choose}>CSV</DropdownMenuItem></DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>);
    const tap = (target: HTMLElement) => user.pointer([{ keys: "[TouchA]", target }, { keys: "[/TouchA]", target }]);
    await tap(screen.getByRole("button", { name: "More" }));
    await tap(await screen.findByRole("menuitem", { name: "Formats" }));
    await tap(await screen.findByRole("menuitem", { name: "CSV" }));
    expect(choose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
  it("activates a real navigation link from the item itself", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Routes>
      <Route path="/" element={<DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem asChild><Link to="/servers">Switch server</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>} />
      <Route path="/servers" element={<h1>Servers</h1>} />
    </Routes></MemoryRouter>);
    await user.tab();
    await user.keyboard("{ArrowDown}");
    const item = await screen.findByRole("menuitem", { name: "Switch server" });
    expect(item.tagName).toBe("A");
    expect(item.getAttribute("href")).toBe("/servers");
    await waitFor(() => expect(document.activeElement).toBe(item));
    await user.keyboard("{Enter}");
    await screen.findByRole("heading", { name: "Servers" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
