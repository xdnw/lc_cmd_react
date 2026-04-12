import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const openCommandMock = vi.fn();

vi.mock("@/components/cmd/CommandLauncherContext", () => ({
  useCommandLauncher: () => ({
    openCommand: openCommandMock,
  }),
}));

import CommandLauncherButton from "./CommandLauncherButton";

describe("CommandLauncherButton", () => {
  beforeEach(() => {
    openCommandMock.mockReset();
  });

  it("opens the shared command launcher with the joined path and initial values", () => {
    render(
      <CommandLauncherButton
        commandPath={["war", "find", "raid"]}
        initialValues={{ nations: ["Rose", "Eclipse"], num_results: "25", nation: "Borg", ignored: undefined }}
        argAliases={{ nations: "targets", num_results: "numResults" }}
        aria-label="Open raid settings"
      >
        open
      </CommandLauncherButton>,
    );

    fireEvent.click(screen.getByRole("button", { name: /open raid settings/i }));

    expect(openCommandMock).toHaveBeenCalledWith("war find raid", { targets: "Rose,Eclipse", numResults: "25" }, null);
  });

  it("does not open the launcher when the click handler cancels the event", () => {
    const handleClick = vi.fn((event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
    });

    render(
      <CommandLauncherButton
        commandPath={["war", "find", "raid"]}
        onClick={handleClick}
        aria-label="Cancelled launcher button"
      >
        cancel
      </CommandLauncherButton>,
    );

    fireEvent.click(screen.getByRole("button", { name: /cancelled launcher button/i }));

    expect(openCommandMock).not.toHaveBeenCalled();
  });
});