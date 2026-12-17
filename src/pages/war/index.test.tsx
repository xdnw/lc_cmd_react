/* eslint-disable react/jsx-no-bind */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveKnownCommandInitialValues } from "@/components/cmd/commandInitialValues";

import WarSection from "./index";

const prefetchQueryMock = vi.fn(() => Promise.resolve(undefined));
const argInputMock = vi.fn(({
  argName,
  initialValue,
  setOutputValue,
}: {
  argName: string;
  initialValue: string;
  setOutputValue: (name: string, value: string) => void;
}) => {
  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    setOutputValue(argName, event.target.value);
  }

  return (
    <input
      aria-label={`war-finder-${argName}`}
      value={initialValue}
      onChange={handleChange}
    />
  );
});
const commandLauncherButtonMock = vi.fn(({
  commandPath,
  initialValues,
  argAliases,
  children,
  ...props
}: {
  commandPath: Parameters<typeof resolveKnownCommandInitialValues>[0];
  initialValues?: Record<string, string>;
  argAliases?: Record<string, string>;
  children: React.ReactNode;
  [key: string]: unknown;
}) => (
  <button
    type="button"
    aria-label={props["aria-label"] as string | undefined}
    data-command-path={commandPath.join(" ")}
    data-initial-values={JSON.stringify(resolveKnownCommandInitialValues(commandPath, initialValues, argAliases))}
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
  default: ({ args }: { args: Record<string, string | string[]> }) => <div data-testid="war-endpoint-wrapper" data-args={JSON.stringify(args)} />,
}));

let sessionMock: { guild: string; nation: number; nation_name: string } | null = null;
vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    session: sessionMock,
  }),
}));

vi.mock("@/components/cmd/CommandLauncherButton", () => ({
  default: (props: Parameters<typeof commandLauncherButtonMock>[0]) => commandLauncherButtonMock(props),
}));

vi.mock("@/components/cmd/ArgInput", () => ({
  default: (props: Parameters<typeof argInputMock>[0]) => argInputMock(props),
}));

function renderWarPage(initialEntry = "/war/demo-nation") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/war" element={<WarSection />} />
        <Route path="/war/:nation" element={<WarSection />} />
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

describe("WarSection settings button", () => {
  beforeEach(() => {
    sessionMock = null;
    argInputMock.mockClear();
    prefetchQueryMock.mockClear();
    commandLauncherButtonMock.mockClear();
  });

  it("deliberately launches guild-default blockade assistance without binding the inspected actor or enemy filter", () => {
    sessionMock = { guild: "123", nation: 92001, nation_name: "Alder Reach" };
    renderWarPage("/war/92003?selector=~enemies&allies=*");
    const button = screen.getByRole("button", { name: "Assist blockaded allies" });
    expect(button.getAttribute("data-command-path")).toBe("war blockade find");
    expect(readButtonInitialValues(button)).toEqual({});
  });

  it("opens the war finder command for the default high tab", () => {
    renderWarPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    const button = screen.getByRole("button", { name: /open high priority settings/i });
    const initialValues = readButtonInitialValues(button);
    const argAliases = readButtonArgAliases(button);

    expect(button.getAttribute("data-command-path")).toBe("war find enemy");
    expect(initialValues).toMatchObject({
      targets: "~enemies,#fighting(~allies),#getStrongestEnemy()>0.66",
      onlyPriority: "True",
      onlyEasy: "True",
    });
    expect(argAliases).toEqual({
      nations: "targets",
    });
  });

  it("switches command wiring between beige enemy filters and infra damage filters", async () => {
    renderWarPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /beige/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open beige settings/i })).toBeTruthy();
    });

    const beigeButton = screen.getByRole("button", { name: /open beige settings/i });
    expect(beigeButton.getAttribute("data-command-path")).toBe("war find enemy");
    expect(readButtonInitialValues(beigeButton)).toMatchObject({
      targets: "~enemies,#color=beige",
      onlyEasy: "True",
      includeInactives: "True",
      includeApplicants: "True",
    });
    expect(readButtonArgAliases(beigeButton)).toEqual({
      nations: "targets",
    });

    fireEvent.click(screen.getByRole("radio", { name: /infra/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open infra settings/i })).toBeTruthy();
    });

    const infraButton = screen.getByRole("button", { name: /open infra settings/i });
    expect(infraButton.getAttribute("data-command-path")).toBe("war find damage");
    expect(readButtonInitialValues(infraButton)).toMatchObject({
      nations: "~enemies",
      includeInactives: "True",
      includeApps: "True",
    });
    expect(readButtonArgAliases(infraButton)).toEqual({});
  });

  it("injects selector query overrides into war target filters", async () => {
    renderWarPage("/war/demo-nation?selector=*");
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /beige/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open beige settings/i })).toBeTruthy();
    });

    const button = screen.getByRole("button", { name: /open beige settings/i });
    expect(readButtonInitialValues(button)).toMatchObject({
      targets: "*,#color=beige",
      onlyEasy: "True",
      includeInactives: "True",
      includeApplicants: "True",
    });
  });

  it("injects allies query overrides into fighting filters", () => {
    renderWarPage("/war/demo-nation?allies=*");
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    const button = screen.getByRole("button", { name: /open high priority settings/i });
    expect(readButtonInitialValues(button)).toMatchObject({
      targets: "~enemies,#fighting(*),#getStrongestEnemy()>0.66",
      onlyPriority: "True",
      onlyEasy: "True",
    });
  });

  it("applies a selector preset in one click without resetting the active finder tab", async () => {
    renderWarPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /beige/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open beige settings/i })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("war-finder-selector"), {
      target: { value: "nation:Borg" },
    });

    const selectorPresetGroup = screen.getByRole("radiogroup", { name: /target selector presets/i });
    const selectorPresetButton = within(selectorPresetGroup).getByRole("radio", { name: /^all nations$/i });
    expect(selectorPresetButton.getAttribute("aria-checked")).toBe("false");
    fireEvent.mouseDown(selectorPresetButton, { button: 0 });
    fireEvent.click(selectorPresetButton);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open beige settings/i })).toBeTruthy();
    });

    expect(selectorPresetButton.getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("war-finder-selector") as HTMLInputElement).value).toBe("*");
    fireEvent.click(screen.getByRole("button", { name: /apply filters/i }));
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));
    expect(readButtonInitialValues(screen.getByRole("button", { name: /open beige settings/i }))).toMatchObject({
      targets: "*,#color=beige",
      onlyEasy: "True",
      includeInactives: "True",
      includeApplicants: "True",
    });
  });

  it("retains the draft on collapse without changing the applied search, then applies it explicitly", () => {
    renderWarPage();
    const appliedArgs = () => JSON.parse(screen.getByTestId("war-endpoint-wrapper").getAttribute("data-args") ?? "{}");
    const original = appliedArgs();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));
    fireEvent.change(screen.getByLabelText("war-finder-selector"), { target: { value: "nation:Borg" } });
    fireEvent.click(screen.getByRole("button", { name: /close filters/i }));
    expect(screen.queryByLabelText("war-finder-selector")).toBeNull();
    expect(appliedArgs()).toEqual(original);
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));
    expect((screen.getByLabelText("war-finder-selector") as HTMLInputElement).value).toBe("nation:Borg");
    fireEvent.click(screen.getByRole("button", { name: /apply filters/i }));
    expect(appliedArgs().nations).toContain("nation:Borg");
  });

  it("applies an allies preset without resetting the active finder tab", async () => {
    renderWarPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /high/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open high priority settings/i })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("war-finder-allies"), {
      target: { value: "nation:Borg" },
    });

    const alliesPresetButton = within(screen.getByRole("radiogroup", { name: /allies selector presets/i })).getByRole("radio", { name: /^server allies$/i });
    expect(alliesPresetButton.getAttribute("aria-checked")).toBe("false");
    fireEvent.mouseDown(alliesPresetButton, { button: 0 });
    fireEvent.click(alliesPresetButton);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open high priority settings/i })).toBeTruthy();
    });

    expect(alliesPresetButton.getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("war-finder-allies") as HTMLInputElement).value).toBe("~allies");
    fireEvent.click(screen.getByRole("button", { name: /apply filters/i }));
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));
    expect(readButtonInitialValues(screen.getByRole("button", { name: /open high priority settings/i }))).toMatchObject({
      targets: "~enemies,#fighting(~allies),#getStrongestEnemy()>0.66",
      onlyPriority: "True",
      onlyEasy: "True",
    });
  });
});