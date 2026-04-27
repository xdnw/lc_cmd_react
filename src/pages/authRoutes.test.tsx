import { render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QueryResult } from "@/lib/BulkQuery";
import { LoginComponent } from "@/pages/login";
import { LogoutComponent } from "@/pages/logout";
import { OAuth2Component } from "@/pages/oauth2";

const {
  cookiesSetMock,
  endpointChildDataRef,
  refetchSessionMock,
  removeQueriesMock,
  showDialogMock,
  useSuspenseQueryMock,
  useParamsMock,
  useSearchParamsMock,
} = vi.hoisted(() => ({
  cookiesSetMock: vi.fn(),
  endpointChildDataRef: { current: { ok: true } },
  refetchSessionMock: vi.fn(),
  removeQueriesMock: vi.fn(),
  showDialogMock: vi.fn(),
  useSuspenseQueryMock: vi.fn(),
  useParamsMock: vi.fn(),
  useSearchParamsMock: vi.fn(),
}));

vi.mock("js-cookie", () => ({
  default: {
    set: cookiesSetMock,
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    removeQueries: removeQueriesMock,
  }),
  useSuspenseQuery: useSuspenseQueryMock,
}));

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    refetchSession: refetchSessionMock,
  }),
}));

vi.mock("@/components/layout/DialogContext", () => ({
  useDialog: () => ({
    showDialog: showDialogMock,
  }),
}));

vi.mock("../../components/layout/DialogContext", () => ({
  useDialog: () => ({
    showDialog: showDialogMock,
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useParams: useParamsMock,
    useSearchParams: useSearchParamsMock,
  };
});

function getRenderPhaseUpdateWarnings(spy: ReturnType<typeof vi.spyOn>) {
  const calls = spy.mock.calls as unknown[][];
  return calls.filter((call) => String(call[0]).includes("Cannot update a component"));
}

describe("auth route success flows", () => {
  beforeEach(() => {
    cookiesSetMock.mockReset();
    endpointChildDataRef.current = { ok: true };
    refetchSessionMock.mockReset();
    removeQueriesMock.mockReset();
    showDialogMock.mockReset();
    useSuspenseQueryMock.mockReset();
    useParamsMock.mockReset();
    useSearchParamsMock.mockReset();
    useParamsMock.mockReturnValue({ token: "test-token" });
    useSearchParamsMock.mockReturnValue([new URLSearchParams("guild=77"), vi.fn()]);
    useSuspenseQueryMock.mockImplementation((options: { queryKey: [string, Record<string, string>] }) => ({
      data: new QueryResult({
        endpoint: options.queryKey[0],
        query: options.queryKey[1],
        update_ms: 1,
        data: endpointChildDataRef.current,
        error: null,
      }),
      refetch: vi.fn(),
      isRefetching: false,
      dataUpdatedAt: 1,
    }));
    window.history.replaceState({}, "", "/?code=oauth-code#/oauth2");
  });

  it("commits login side effects after render without a render-phase update warning", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <StrictMode>
        <MemoryRouter>
          <LoginComponent />
        </MemoryRouter>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(cookiesSetMock).toHaveBeenCalledTimes(1);
      expect(refetchSessionMock).toHaveBeenCalledTimes(1);
    });

    expect(removeQueriesMock).not.toHaveBeenCalled();
    expect(getRenderPhaseUpdateWarnings(consoleErrorSpy)).toHaveLength(0);

    consoleErrorSpy.mockRestore();
  });

  it("commits OAuth success side effects after render without a render-phase update warning", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <StrictMode>
        <MemoryRouter>
          <OAuth2Component />
        </MemoryRouter>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(cookiesSetMock).toHaveBeenCalledTimes(1);
      expect(refetchSessionMock).toHaveBeenCalledTimes(1);
    });

    expect(removeQueriesMock).not.toHaveBeenCalled();
    expect(getRenderPhaseUpdateWarnings(consoleErrorSpy)).toHaveLength(0);

    consoleErrorSpy.mockRestore();
  });

  it("commits logout side effects after render without a render-phase update warning", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const localStorageClearSpy = vi.spyOn(Storage.prototype, "clear").mockImplementation(() => undefined);

    render(
      <StrictMode>
        <MemoryRouter>
          <LogoutComponent />
        </MemoryRouter>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(localStorageClearSpy).toHaveBeenCalledTimes(1);
    });

    expect(getRenderPhaseUpdateWarnings(consoleErrorSpy)).toHaveLength(0);

    localStorageClearSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
});