import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BlitzExecuteBand } from "./BlitzControlBands";

describe("BlitzExecuteBand", () => {
  it("renders one remove button per declarer side", () => {
    const onClearAttackerDeclaredWars = vi.fn();
    const onClearDefenderDeclaredWars = vi.fn();

    render(
      <BlitzExecuteBand
        editLocked={false}
        attackerDeclaredWarCount={2}
        defenderDeclaredWarCount={1}
        running={false}
        showCopyTsv={false}
        onDeclareOffensive={() => undefined}
        onDeclareDefensive={() => undefined}
        onClearAttackerDeclaredWars={onClearAttackerDeclaredWars}
        onClearDefenderDeclaredWars={onClearDefenderDeclaredWars}
        onRunPlanner={() => undefined}
        onOpenCopyTsv={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /remove 2 attacker declared wars/i }));
    fireEvent.click(screen.getByRole("button", { name: /remove 1 defender declared war/i }));

    expect(onClearAttackerDeclaredWars).toHaveBeenCalledTimes(1);
    expect(onClearDefenderDeclaredWars).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /attacker def/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /defender def/i })).toBeNull();
  });
});