import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BlitzExecuteBand, BlitzSelectRowsBand } from "./BlitzControlBands";

describe("BlitzExecuteBand", () => {
  it("offers scoped removal only through the occupied openings control", () => {
    const onClearAttackerDeclaredWars = vi.fn();
    const onClearDefenderDeclaredWars = vi.fn();
    const optimize = vi.fn();
    const simulate = vi.fn();

    render(
      <BlitzExecuteBand
        editLocked={false}
        attackerDeclaredWarCount={2}
        defenderDeclaredWarCount={1}
        running={false}
        runMode={null}
        showCopyTsv={false}
        onClearAttackerDeclaredWars={onClearAttackerDeclaredWars}
        onClearDefenderDeclaredWars={onClearDefenderDeclaredWars}
        onRunPlanner={optimize}
        onSimulatePlan={simulate}
        onOpenCopyTsv={() => undefined}
      />,
    );

    expect(screen.queryByRole("button",{name:/remove 2 attacker openings/i})).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "3 openings" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove 2 attacker openings" }));
    fireEvent.click(screen.getByRole("button", { name: "3 openings" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove 1 defender opening" }));

    fireEvent.click(screen.getByRole("button", { name: "Optimize" }));
    fireEvent.click(screen.getByRole("button", { name: "Simulate plan" }));
    expect(optimize).toHaveBeenCalledTimes(1);
    expect(simulate).toHaveBeenCalledTimes(1);
    expect(onClearAttackerDeclaredWars).toHaveBeenCalledTimes(1);
    expect(onClearDefenderDeclaredWars).toHaveBeenCalledTimes(1);
  });

  it("places bulk pair declarations beside the actual two-side selection", () => {
    const declare = vi.fn();
    const props = {
      visibleCount: 20, selectedCount: 0, selectedAttackerCount:0, selectedDefenderCount:0,
      onDeclareOffensive: declare, onDeclareDefensive: vi.fn(), allRowsExpanded: false,
      rowMatchQuery:"", onRowMatchQueryChange:vi.fn(), onSelectVisible:vi.fn(), onClearSelected:vi.fn(),
      onSelectMatched:vi.fn(), onToggleAllRowsExpanded:vi.fn(), overridesOpen:false, onToggleOverrides:vi.fn(),
    };
    const { rerender } = render(<BlitzSelectRowsBand {...props}/>);
    expect(screen.queryByRole("button", {name:/add openings/i})).toBeNull();
    rerender(<BlitzSelectRowsBand {...props} selectedCount={3} selectedAttackerCount={2} selectedDefenderCount={1}/>);
    expect(screen.getByText("2 attackers · 1 defender selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name:"Add 2 openings"}));
    expect(declare).toHaveBeenCalledTimes(1);
  });
});
