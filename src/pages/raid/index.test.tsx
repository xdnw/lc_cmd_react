import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RaidSection from "./index";

const prefetchQueryMock = vi.fn(() => Promise.resolve(undefined));
const commandLauncherButtonMock = vi.fn(({
  commandPath,
  initialValues,
  argAliases,
  children,
  ...props
}: {
  commandPath: string[];
  initialValues?: Record<string, string>;
  argAliases?: Record<string, string>;
  children: React.ReactNode;
  [key: string]: unknown;
}) => (
  <button
    type="button"
    aria-label={props["aria-label"] as string | undefined}
    data-command-path={commandPath.join(" ")}
    data-initial-values={JSON.stringify(initialValues ?? {})}
    data-arg-aliases={JSON.stringify(argAliases ?? {})}
  >
    {children}
  </button>
));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    prefetchQuery: prefetchQueryMock,
  }),
}));

vi.mock("@/components/api/bulkwrapper", () => ({
  default: () => <div data-testid="raid-endpoint-wrapper" />,
}));

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    session: null,
  }),
}));

vi.mock("@/components/cmd/CommandLauncherButton", () => ({
  default: (props: Parameters<typeof commandLauncherButtonMock>[0]) => commandLauncherButtonMock(props),
}));

function renderRaidPage(initialEntry = "/raid/demo-nation") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/raid/:nation" element={<RaidSection />} />
      </Routes>
    </MemoryRouter>,
  );
}

function readButtonInitialValues(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-initial-values") ?? "{}");
}

function readButtonArgAliases(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-arg-aliases") ?? "{}");
}

describe("RaidSection settings button", () => {
  beforeEach(() => {
    prefetchQueryMock.mockClear();
    commandLauncherButtonMock.mockClear();
  });

  it("opens the raid command for raid tabs with the active tab defaults", () => {
    renderRaidPage();

    const button = screen.getByRole("button", { name: /open applicants 7d settings/i });
    const initialValues = readButtonInitialValues(button);
    const argAliases = readButtonArgAliases(button);

    expect(button.getAttribute("data-command-path")).toBe("war find raid");
    expect(initialValues).toMatchObject({
      nation: "demo-nation",
      nations: "*,#position<=1",
      num_results: "25",
    });
    expect(argAliases).toMatchObject({
      nations: "targets",
      num_results: "numResults",
    });
  });

  it("switches the settings button to the unprotected command on the unprotected tab", async () => {
    renderRaidPage();

    fireEvent.click(screen.getByRole("tab", { name: /unprotected/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open unprotected settings/i })).toBeTruthy();
    });

    const button = screen.getByRole("button", { name: /open unprotected settings/i });
    const initialValues = readButtonInitialValues(button);
    const argAliases = readButtonArgAliases(button);

    expect(button.getAttribute("data-command-path")).toBe("war find unprotected");
    expect(initialValues).toMatchObject({
      nation: "demo-nation",
      nations: "*",
      ignoreODP: "True",
      includeAllies: "True",
      maxRelativeCounterStrength: "90",
    });
    expect(argAliases).toMatchObject({
      nation: "nationsToBlitzWith",
      nations: "targets",
      num_results: "numResults",
    });
  });
});