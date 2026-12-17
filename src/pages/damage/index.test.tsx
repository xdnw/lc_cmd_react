/* eslint-disable react/jsx-no-bind */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveKnownCommandInitialValues } from "@/components/cmd/commandInitialValues";

import DamageSection from "./index";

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
  default: () => <div data-testid="damage-endpoint-wrapper" />,
}));

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    session: null,
  }),
}));

vi.mock("@/components/cmd/CommandLauncherButton", () => ({
  default: (props: Parameters<typeof commandLauncherButtonMock>[0]) => commandLauncherButtonMock(props),
}));

vi.mock("@/components/cmd/ArgInput", () => ({
  default: (props: Parameters<typeof argInputMock>[0]) => argInputMock(props),
}));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="damage-location-search">{location.search}</div>;
}

function renderDamagePage(initialEntry = "/damage/demo-nation") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/damage" element={<DamageSection />} />
        <Route path="/damage/:nation" element={<DamageSection />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

function readButtonInitialValues(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-initial-values") ?? "{}");
}

function readButtonArgAliases(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-arg-aliases") ?? "{}");
}

function readLocationSearch(): URLSearchParams {
  return new URLSearchParams(screen.getByTestId("damage-location-search").textContent ?? "");
}

describe("DamageSection settings button", () => {
  beforeEach(() => {
    argInputMock.mockClear();
    prefetchQueryMock.mockClear();
    commandLauncherButtonMock.mockClear();
  });

  it("opens the damage command for the default active tab", () => {
    renderDamagePage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    const button = screen.getByRole("button", { name: /open active settings/i });
    const initialValues = readButtonInitialValues(button);
    const argAliases = readButtonArgAliases(button);

    expect(button.getAttribute("data-command-path")).toBe("war find damage");
    expect(initialValues).toMatchObject({
      nations: "~enemies",
    });
    expect(argAliases).toEqual({});
  });

  it("keeps shared damage command args when switching presets", async () => {
    renderDamagePage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /weak/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open weak settings/i })).toBeTruthy();
    });

    const weakButton = screen.getByRole("button", { name: /open weak settings/i });
    expect(readButtonInitialValues(weakButton)).toMatchObject({
      nations: "~enemies",
      includeApps: "True",
      includeInactives: "True",
      filterWeak: "True",
    });

    fireEvent.click(screen.getByRole("radio", { name: /no vds \+ id/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open no vds \+ id settings/i })).toBeTruthy();
    });

    const combinedButton = screen.getByRole("button", { name: /open no vds \+ id settings/i });
    expect(readButtonInitialValues(combinedButton)).toMatchObject({
      nations: "~enemies,#hasProject(iron_dome)=0,#hasProject(vital_defense_system)=0",
    });
    expect(readButtonArgAliases(combinedButton)).toEqual({});
  });

  it("reads query-string nation state and writes selector overrides back to the URL", async () => {
    renderDamagePage("/damage?nation=query-nation&selector=*");
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    expect(screen.getByText("query-nation", { selector: "span" })).toBeTruthy();
    expect(readLocationSearch().get("nation")).toBe("query-nation");
    expect(readLocationSearch().get("selector")).toBe("*");

    const activeButton = screen.getByRole("button", { name: /open active settings/i });
    expect(readButtonInitialValues(activeButton)).toMatchObject({
      nations: "*",
    });

    fireEvent.change(screen.getByRole("textbox", { name: /war-finder-selector/i }), {
      target: { value: "#cities<10,#vm_turns=0" },
    });

    expect(readLocationSearch().get("selector")).toBe("*");
    fireEvent.click(screen.getByRole("button", { name: /apply filters/i }));
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));
    expect(readLocationSearch().get("selector")).toBe("#cities<10,#vm_turns=0");

    fireEvent.click(screen.getByRole("radio", { name: /no vds \+ id/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open no vds \+ id settings/i })).toBeTruthy();
    });

    const combinedButton = screen.getByRole("button", { name: /open no vds \+ id settings/i });
    expect(readButtonInitialValues(combinedButton)).toMatchObject({
      nations: "(#cities<10,#vm_turns=0),#hasProject(iron_dome)=0,#hasProject(vital_defense_system)=0",
    });
  });
});