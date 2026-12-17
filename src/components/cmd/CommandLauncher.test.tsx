import { Activity, useCallback, useEffect, type ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routeConfigs } from "@/appRoutes";

const navigateMock = vi.fn();
const useLocationMock = vi.fn(() => ({ pathname: "/command/test" }));
const { mockCommand, mockRaidCommand } = vi.hoisted(() => {
  const mockCommand = {
    name: "alpha",
    getPathString: () => "alpha",
    getDescShort: () => "Alpha command",
    getArguments: () => [{ name: "user" }],
  };
  const mockRaidCommand = {
    name: "war find raid",
    getPathString: () => "war find raid",
    getDescShort: () => "Raid finder",
    getArguments: () => [{ name: "targets" }, { name: "numResults" }, { name: "weakground" }],
  };
  return { mockCommand, mockRaidCommand };
});

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();

  return {
    ...actual,
    useNavigate: () => navigateMock,
    useLocation: () => useLocationMock(),
    Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => <a href={typeof to === "string" ? to : "#"} className={className}>{children}</a>,
  };
});

vi.mock("@/components/ui/mode-toggle.tsx", () => ({
  ModeToggle: () => <div>mode-toggle</div>,
}));

vi.mock("@/components/layout/logged-in-dropdown.tsx", () => ({
  default: () => <div>logged-in</div>,
}));

vi.mock("@/components/layout/logged-out-dropdown.tsx", () => ({
  default: () => <div>logged-out</div>,
}));

vi.mock("@/utils/Auth.ts", () => ({
  hasToken: () => false,
}));

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    session: null,
    error: null,
    isLoading: false,
    isFetching: false,
    setSession: vi.fn(),
    setError: vi.fn(),
    refetchSession: vi.fn(),
  }),
}));

vi.mock("@/components/ui/dialog", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/ui/dialog")>(),
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div data-testid="dialog-root">{children}</div> : null),
  DialogContent: ({ children, headerActions }: { children: React.ReactNode; headerActions?: React.ReactNode }) => <div>{headerActions}{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DIALOG_CHROME_BUTTON_CLASS_NAME: "dialog-chrome",
  DIALOG_EXPAND_BUTTON_CLASS_NAME: "dialog-expand",
}));

vi.mock("@/components/cmd/CmdList", () => ({
  default: ({
    state,
    onStateChange,
    onSelectCommand,
    onRequestClose,
  }: {
    state: { query: string; showFilters: boolean; filters: { triFilters: Record<string, string>; hasArgs: string; rolesAny: string; requiredArgs: string } };
    onStateChange: (state: { query: string; showFilters: boolean; filters: { triFilters: Record<string, string>; hasArgs: string; rolesAny: string; requiredArgs: string } }) => void;
    onSelectCommand: (command: typeof mockCommand) => void;
    onRequestClose?: () => void;
  }) => {
    const handleSetQuery = useCallback(() => {
      onStateChange({ ...state, query: "alpha" });
    }, [onStateChange, state]);

    const handleOpenCommand = useCallback(() => {
      onSelectCommand(mockCommand);
    }, [onSelectCommand]);

    const handleRequestClose = useCallback(() => {
      onRequestClose?.();
    }, [onRequestClose]);

    return (
      <div>
        <div data-testid="browser-query">{state.query}</div>
        <button type="button" onClick={handleSetQuery}>set browser query</button>
        <button type="button" onClick={handleOpenCommand}>open command</button>
        <button type="button" onClick={handleRequestClose}>close browser</button>
      </div>
    );
  },
}));

vi.mock("@/components/cmd/CommandDialogForm", () => ({
  default: ({
    initialValues,
    onRequestBack,
    onOutputChange,
  }: {
    initialValues?: Record<string, string>;
    onRequestBack?: () => void;
    onOutputChange?: (output: Record<string, string | string[]>) => void;
  }) => {
    useEffect(() => {
      onOutputChange?.({ user: "demo" });
    }, [onOutputChange]);

    const handleRequestBack = useCallback(() => {
      onRequestBack?.();
    }, [onRequestBack]);

    return (
      <div>
        <div data-testid="command-initial-values">{JSON.stringify(initialValues ?? {})}</div>
        <button type="button" onClick={handleRequestBack}>request shell back</button>
      </div>
    );
  },
}));

vi.mock("@/components/cmd/commandLaunchUtils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/cmd/commandLaunchUtils")>();
  return {
    ...actual,
    isEditableTarget: () => false,
  };
});

vi.mock("@/utils/Command", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/Command")>();
  return { ...actual, CM: {
    placeholders: actual.CM.placeholders.bind(actual.CM),
    getCommands: () => [mockCommand, mockRaidCommand],
    get: (path: string[]) => {
      const joined = path.join(" ");
      if (joined === "war find raid") {
        return mockRaidCommand;
      }
      return joined === "alpha" ? mockCommand : actual.CM.get(path as Parameters<typeof actual.CM.get>[0]);
    },
  } };
});

import CommandLauncher from "./CommandLauncher";
import CommandLauncherButton from "./CommandLauncherButton";
import Navbar from "@/components/layout/navbar";
import { CommandLauncherProvider, useCommandLauncher, useCommandRouteDraft } from "./CommandLauncherContext";
import { beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";

function renderLauncher(children: ReactNode = <CommandLauncher />) {
  return render(
    <CommandLauncherProvider>
      {children}
    </CommandLauncherProvider>,
  );
}

describe("CommandLauncher", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    useLocationMock.mockReturnValue({ pathname: "/command/test" });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("leaves command paste inside an embedded editor to that editor", () => {
    renderLauncher(<><CommandLauncher /><div data-command-root="true" data-testid="embedded-editor" /></>);
    fireEvent.paste(screen.getByTestId("embedded-editor"), { clipboardData: { getData: () => "/alpha user:demo" } });
    expect(screen.queryByTestId("dialog-root")).toBeNull();
  });

  it("restores the browser snapshot when the modal back button is used", () => {
    renderLauncher();

    fireEvent.keyDown(window, { key: "/" });
    fireEvent.click(screen.getByRole("button", { name: /set browser query/i }));
    expect(screen.getByTestId("browser-query").textContent).toBe("alpha");

    fireEvent.click(screen.getByRole("button", { name: /^open command$/i }));
    expect(screen.getByRole("button", { name: /return to command list/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /return to command list/i }));
    expect(screen.getByTestId("browser-query").textContent).toBe("alpha");
  });

  it("ignores the global launcher shortcut while the launcher is already open", () => {
    renderLauncher();

    fireEvent.keyDown(window, { key: "/" });
    fireEvent.click(screen.getByRole("button", { name: /set browser query/i }));
    expect(screen.getByTestId("browser-query").textContent).toBe("alpha");

    fireEvent.keyDown(window, { key: "/" });
    expect(screen.getByTestId("browser-query").textContent).toBe("alpha");
  });

  it("focuses the existing command list page search instead of opening the modal", () => {
    useLocationMock.mockReturnValue({ pathname: "/commands" });

    renderLauncher(
      <>
        <div hidden aria-hidden="true">
          <input data-command-browser-search="page" aria-label="Stale command list search" />
        </div>
        <input data-command-browser-search="page" aria-label="Command list search" />
        <CommandLauncher />
      </>,
    );

    const pageSearch = screen.getByRole("textbox", { name: /command list search/i });

    fireEvent.keyDown(window, { key: "/" });

    expect(document.activeElement).toBe(pageSearch);
    expect(screen.queryByTestId("dialog-root")).toBeNull();
  });

  it("restores the browser snapshot when the command shell requests back", () => {
    renderLauncher();

    fireEvent.keyDown(window, { key: "/" });
    fireEvent.click(screen.getByRole("button", { name: /set browser query/i }));
    fireEvent.click(screen.getByRole("button", { name: /^open command$/i }));

    fireEvent.click(screen.getByRole("button", { name: /request shell back/i }));
    expect(screen.getByTestId("browser-query").textContent).toBe("alpha");
  });

  it("opens the launcher from the navbar trigger", () => {
    renderLauncher(
      <>
        <Navbar routeConfigs={routeConfigs} showContextBar={false} />
        <CommandLauncher />
      </>,
    );

    fireEvent.click(screen.getAllByLabelText(/open command launcher/i)[0]!);
    expect(screen.getByTestId("dialog-root")).toBeTruthy();
    expect(screen.getByTestId("browser-query")).toBeTruthy();
  });

  it("navigates when the browser expand action is used", () => {
    renderLauncher();

    fireEvent.keyDown(window, { key: "/" });
    fireEvent.click(screen.getByRole("button", { name: /open commands page/i }));

    expect(navigateMock).toHaveBeenCalledWith({ pathname: "/commands", search: "" }, { state: { __lcCommandRouteDraft: expect.any(String) } });
  });

  it("expands with a scope-owned in-memory draft, not URL or history values", () => {
    function DraftProbe({ state }: { state?: unknown }) {
      const draft = useCommandRouteDraft(state ?? navigateMock.mock.calls[navigateMock.mock.calls.length - 1]?.[1]?.state);
      return <div data-testid="route-draft">{JSON.stringify(draft)}</div>;
    }

    const mounted = renderLauncher(<><CommandLauncher /><DraftProbe /></>);
    fireEvent.keyDown(window, { key: "/" });
    fireEvent.click(screen.getByRole("button", { name: /^open command$/i }));
    fireEvent.click(screen.getByRole("button", { name: /open \/alpha page/i }));

    expect(navigateMock).toHaveBeenCalledWith({ pathname: "/command/alpha", search: "" }, { state: { __lcCommandRouteDraft: expect.any(String) } });
    expect(JSON.stringify(navigateMock.mock.calls)).not.toContain("demo");
    expect(screen.getByTestId("route-draft").textContent).toContain("demo");

    const oldState = navigateMock.mock.calls[navigateMock.mock.calls.length - 1]?.[1]?.state;
    mounted.unmount();
    const transition = beginScopeTransition();
    finishScopeTransition(transition);
    renderLauncher(<DraftProbe state={oldState} />);
    expect(screen.getByTestId("route-draft").textContent).toBe("");
  });

  it("retains launcher reach after a same-scope request fence advances", () => {
    renderLauncher(<CommandLauncher />);
    act(() => {
      const transition = beginScopeTransition();
      finishScopeTransition(transition);
    });
    fireEvent.keyDown(window, { key: "/" });
    fireEvent.click(screen.getByRole("button", { name: /^open command$/i }));
    fireEvent.click(screen.getByRole("button", { name: /open \/alpha page/i }));
    expect(navigateMock).toHaveBeenCalledWith({ pathname: "/command/alpha", search: "" }, { state: { __lcCommandRouteDraft: expect.any(String) } });
  });

  it("preserves an owned route draft and edited history through Activity suspension", () => {
    let routeState: Record<string, string> | undefined;
    function Probe() {
      const launcher = useCommandLauncher();
      const draft = useCommandRouteDraft(routeState);
      return <>
        <button onClick={() => {
          launcher.openCommand("alpha", { user: "initial" }, null);
          routeState = launcher.rememberRouteDraft({ kind: "command", path: "alpha", values: { user: "route-local" } });
        }}>start draft</button>
        <button onClick={() => launcher.setCommandOutput({ user: "edited" })}>edit draft</button>
        <span data-testid="modal-draft">{launcher.commandModalState?.initialValues.user}</span>
        <span data-testid="route-draft">{draft?.kind === "command" ? draft.values.user : ""}</span>
      </>;
    }
    const tree = (hidden: boolean) => (
      <Activity mode={hidden ? "hidden" : "visible"}><CommandLauncherProvider><Probe /></CommandLauncherProvider></Activity>
    );
    const mounted = render(tree(false));
    fireEvent.click(screen.getByRole("button", { name: "start draft" }));
    fireEvent.click(screen.getByRole("button", { name: "edit draft" }));
    const history = window.history.state;
    expect(screen.getByTestId("route-draft").textContent).toBe("route-local");
    let epoch!: number;
    act(() => { epoch = beginScopeTransition(); });
    mounted.rerender(tree(true));
    act(() => { finishScopeTransition(epoch); });
    mounted.rerender(tree(false));
    expect(window.history.state.__lcCommandLauncher).toBe(history.__lcCommandLauncher);
    expect(screen.getByTestId("route-draft").textContent).toBe("route-local");

    fireEvent(window, new PopStateEvent("popstate", { state: null }));
    fireEvent(window, new PopStateEvent("popstate", { state: history }));
    expect(screen.getByTestId("modal-draft").textContent).toBe("edited");
    expect(JSON.stringify(history)).not.toContain("edited");
  });

  it("seeds the shared command modal with launcher button initial values", () => {
    renderLauncher(
      <>
        <CommandLauncherButton
          commandPath={["war", "find", "raid"]}
          initialValues={{ nations: ["Rose", "Eclipse"], num_results: "25", nation: "Borg", weak_ground: "true", ignored: undefined }}
          argAliases={{ nations: "targets", num_results: "numResults", weak_ground: "weakground" }}
          aria-label="Open seeded raid command"
        >
          open seeded raid command
        </CommandLauncherButton>
        <CommandLauncher />
      </>,
    );

    fireEvent.click(screen.getByRole("button", { name: /open seeded raid command/i }));

    expect(screen.getByTestId("command-initial-values").textContent).toBe(
      JSON.stringify({ targets: "Rose,Eclipse", numResults: "25", weakground: "true" }),
    );
  });
  it("keeps seeded values out of history and ignores old opaque entries after a scope change", () => {
    const children = <>
      <CommandLauncherButton commandPath={["war", "find", "raid"]} initialValues={{ targets: "private-fixture" }} aria-label="Open seeded">
        Open seeded
      </CommandLauncherButton>
      <CommandLauncher />
    </>;
    const first = renderLauncher(children);
    fireEvent.click(screen.getByRole("button", { name: "Open seeded" }));
    expect(screen.getByTestId("command-initial-values").textContent).toContain("private-fixture");
    const oldHistory = window.history.state;
    expect(typeof oldHistory.__lcCommandLauncher).toBe("string");
    expect(JSON.stringify(oldHistory)).not.toContain("private-fixture");

    // Ordinary same-scope back/forward can restore the in-memory draft.
    fireEvent(window, new PopStateEvent("popstate", { state: null }));
    expect(screen.queryByTestId("dialog-root")).toBeNull();
    fireEvent(window, new PopStateEvent("popstate", { state: oldHistory }));
    expect(screen.getByTestId("command-initial-values").textContent).toContain("demo");

    first.unmount();
    const transition = beginScopeTransition();
    finishScopeTransition(transition);
    renderLauncher(children);
    fireEvent(window, new PopStateEvent("popstate", { state: oldHistory }));
    expect(screen.queryByTestId("dialog-root")).toBeNull();
  });

});
