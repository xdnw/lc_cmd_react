import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DropdownActionButton } from "./dropdown-action-button";
import { DropdownMenuItem } from "./dropdown-menu";

afterEach(() => {
  cleanup();
});

describe("DropdownActionButton", () => {
  it("runs the default action from the main button", () => {
    const onDefaultAction = vi.fn();

    render(
      <DropdownActionButton label="Declare" dropdownLabel="Declaration actions" onDefaultAction={onDefaultAction}>
        <DropdownMenuItem>Defensive declarations</DropdownMenuItem>
      </DropdownActionButton>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Declare" }));

    expect(onDefaultAction).toHaveBeenCalledTimes(1);
  });

  it("opens the secondary action menu from the chevron button", async () => {
    const onDefaultAction = vi.fn();
    const onSecondaryAction = vi.fn();

    render(
      <DropdownActionButton label="Declare" dropdownLabel="Declaration actions" onDefaultAction={onDefaultAction}>
        <DropdownMenuItem onClick={onSecondaryAction}>Defensive declarations</DropdownMenuItem>
      </DropdownActionButton>,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Declaration actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Defensive declarations" }));

    expect(onDefaultAction).not.toHaveBeenCalled();
    expect(onSecondaryAction).toHaveBeenCalledTimes(1);
  });

  it("disables both action surfaces together", () => {
    const onDefaultAction = vi.fn();

    render(
      <DropdownActionButton label="Declare" dropdownLabel="Declaration actions" disabled onDefaultAction={onDefaultAction}>
        <DropdownMenuItem>Defensive declarations</DropdownMenuItem>
      </DropdownActionButton>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Declare" }));
    fireEvent.click(screen.getByRole("button", { name: "Declaration actions" }));

    expect(onDefaultAction).not.toHaveBeenCalled();
    expect(screen.queryByRole("menuitem", { name: "Defensive declarations" })).toBeNull();
  });
});