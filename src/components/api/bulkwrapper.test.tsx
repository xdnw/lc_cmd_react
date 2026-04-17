/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { QueryClient, QueryClientProvider, useSuspenseQuery } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiEndpoint, QueryResult, type CommonEndpoint } from "@/lib/BulkQuery";

import EndpointWrapper from "./bulkwrapper";

vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-query")>("@tanstack/react-query");
  return {
    ...actual,
    useSuspenseQuery: vi.fn(),
  };
});

const mockedUseSuspenseQuery = vi.mocked(useSuspenseQuery);

type TestData = { value: string };
type TestArgs = { nations?: string };

const TEST_ENDPOINT: CommonEndpoint<TestData, TestArgs, TestArgs> = {
  endpoint: new ApiEndpoint<TestData>(
    "raid",
    "raid",
    { nations: { name: "nations", type: "Set<DBNation>" } },
    (data) => data as TestData,
    0,
    "None",
    "TestData",
    "",
    false,
  ),
};

function renderSubject() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  function Harness() {
    const [nations, setNations] = useState("~enemies");

    return (
      <div>
        <button type="button" onClick={() => setNations("*")}>Set wildcard</button>
        <EndpointWrapper endpoint={TEST_ENDPOINT} args={{ nations }}>
          {({ data }) => <div data-testid="query-result">{data.value}</div>}
        </EndpointWrapper>
      </div>
    );
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <Harness />
    </QueryClientProvider>,
  );
}

describe("EndpointWrapper", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockedUseSuspenseQuery.mockImplementation((options) => {
      const [, query] = options.queryKey as [string, { nations?: string }];
      const result = query.nations === "~enemies"
        ? new QueryResult<TestData>({
          endpoint: "raid",
          query,
          update_ms: Date.now(),
          data: null,
          error: "Cannot parse class java.lang.String to interface java.util.Set for api raid parameter nations(value is: ~enemies)",
        })
        : new QueryResult<TestData>({
          endpoint: "raid",
          query,
          update_ms: Date.now(),
          data: { value: query.nations ?? "" },
          error: null,
        });

      return {
        data: result,
        refetch: vi.fn(),
        isRefetching: false,
      } as never;
    });
  });

  afterEach(() => {
    mockedUseSuspenseQuery.mockReset();
    vi.restoreAllMocks();
  });

  it("resets a latched backend error when the query args change", async () => {
    renderSubject();

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("BackendError: Cannot parse class java.lang.String to interface java.util.Set");
    });

    fireEvent.click(screen.getByRole("button", { name: /set wildcard/i }));

    await waitFor(() => {
      expect(screen.getByTestId("query-result").textContent).toBe("*");
    });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(mockedUseSuspenseQuery).toHaveBeenCalledWith(expect.objectContaining({
      queryKey: ["raid", { nations: "~enemies" }],
    }));
    expect(mockedUseSuspenseQuery).toHaveBeenCalledWith(expect.objectContaining({
      queryKey: ["raid", { nations: "*" }],
    }));
  });
});