/* eslint-disable react/jsx-no-bind */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveKnownCommandInitialValues } from "@/components/cmd/commandInitialValues";

import SpySection from "./index";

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
  default: () => <div data-testid="spy-endpoint-wrapper" />,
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

function renderSpyPage(initialEntry = "/spy/demo-nation") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/spy" element={<SpySection />} />
        <Route path="/spy/:nation" element={<SpySection />} />
      </Routes>
    </MemoryRouter>,
  );
}

function readButtonInitialValues(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-initial-values") ?? "{}");
}

describe("SpySection settings button", () => {
  beforeEach(() => {
    argInputMock.mockClear();
    prefetchQueryMock.mockClear();
    commandLauncherButtonMock.mockClear();
  });

  it("opens the spy target command by default", () => {
    renderSpyPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    const button = screen.getByRole("button", { name: /open spies settings/i });
    const initialValues = readButtonInitialValues(button);

    expect(button.getAttribute("data-command-path")).toBe("spy find target");
    expect(initialValues).toMatchObject({
      attacker: "demo-nation",
      targets: "~enemies,#active_m<1440",
      operations: "SPIES",
    });
  });

  it("switches the settings button to spy find intel on the intel tab", async () => {
    renderSpyPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /^intel$/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open intel settings/i })).toBeTruthy();
    });

    const button = screen.getByRole("button", { name: /open intel settings/i });
    const initialValues = readButtonInitialValues(button);

    expect(button.getAttribute("data-command-path")).toBe("spy find intel");
    expect(initialValues).toMatchObject({
      attacker: "demo-nation",
    });
    expect(initialValues.targets).toBeUndefined();
    expect(initialValues.operations).toBeUndefined();
  });

  it("does not inject selector targets into intel command defaults", async () => {
    renderSpyPage("/spy/demo-nation?selector=~allies");
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /^intel$/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open intel settings/i })).toBeTruthy();
    });

    const button = screen.getByRole("button", { name: /open intel settings/i });
    const initialValues = readButtonInitialValues(button);

    expect(initialValues).toMatchObject({
      attacker: "demo-nation",
    });
    expect(initialValues.targets).toBeUndefined();
  });

  it("shows target scope only for searches which use it", async () => {
    renderSpyPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    expect(screen.getByText("Target scope")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: /^intel$/i }));

    await waitFor(() => {
      expect(screen.queryByText("Target scope")).toBeNull();
    });

    fireEvent.click(screen.getByRole("radio", { name: /^spies$/i }));

    await waitFor(() => {
      expect(screen.queryByText(/this option ignores selector filters/i)).toBeNull();
    });
  });
});
