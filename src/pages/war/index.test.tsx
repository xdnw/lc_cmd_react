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
  default: () => <div data-testid="war-endpoint-wrapper" />,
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
    argInputMock.mockClear();
    prefetchQueryMock.mockClear();
    commandLauncherButtonMock.mockClear();
  });

  it("opens the war finder command for the default high tab", () => {
    renderWarPage();

    const button = screen.getByRole("button", { name: /open high settings/i });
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

    fireEvent.click(screen.getByRole("tab", { name: /beige/i }));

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

    fireEvent.click(screen.getByRole("tab", { name: /infra/i }));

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

    fireEvent.click(screen.getByRole("tab", { name: /beige/i }));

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

    const button = screen.getByRole("button", { name: /open high settings/i });
    expect(readButtonInitialValues(button)).toMatchObject({
      targets: "~enemies,#fighting(*),#getStrongestEnemy()>0.66",
      onlyPriority: "True",
      onlyEasy: "True",
    });
  });

  it("applies a selector preset in one click without resetting the active finder tab", async () => {
    renderWarPage();

    fireEvent.click(screen.getByRole("tab", { name: /beige/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open beige settings/i })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("war-finder-selector"), {
      target: { value: "nation:Borg" },
    });

    const selectorPresetGroup = screen.getByRole("group", { name: /target selector presets/i });
    const selectorPresetButton = within(selectorPresetGroup).getByRole("button", { name: /^\*$/i });
    fireEvent.mouseDown(selectorPresetButton, { button: 0 });
    fireEvent.click(selectorPresetButton);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open beige settings/i })).toBeTruthy();
    });

    expect((screen.getByLabelText("war-finder-selector") as HTMLInputElement).value).toBe("*");
    expect(readButtonInitialValues(screen.getByRole("button", { name: /open beige settings/i }))).toMatchObject({
      targets: "*,#color=beige",
      onlyEasy: "True",
      includeInactives: "True",
      includeApplicants: "True",
    });
  });

  it("applies an allies preset without resetting the active finder tab", async () => {
    renderWarPage();

    fireEvent.click(screen.getByRole("tab", { name: /high/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open high settings/i })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText("war-finder-allies"), {
      target: { value: "nation:Borg" },
    });

    const alliesPresetButton = screen.getByRole("button", { name: /^~allies$/i });
    fireEvent.mouseDown(alliesPresetButton, { button: 0 });
    fireEvent.click(alliesPresetButton);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open high settings/i })).toBeTruthy();
    });

    expect((screen.getByLabelText("war-finder-allies") as HTMLInputElement).value).toBe("~allies");
    expect(readButtonInitialValues(screen.getByRole("button", { name: /open high settings/i }))).toMatchObject({
      targets: "~enemies,#fighting(~allies),#getStrongestEnemy()>0.66",
      onlyPriority: "True",
      onlyEasy: "True",
    });
  });
});