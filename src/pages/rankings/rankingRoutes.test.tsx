/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import EditRankingRoute from "./edit_ranking";
import ViewRankingRoute from "./view_ranking";

const SAMPLE_RESULT = {
  kind: "NATION_ATTRIBUTE",
  keyType: "NATION",
  keyIds: [1],
  valueColumns: [{ kind: "PRIMARY", format: "NUMBER", values: [123] }],
  sectionRanges: [{ kind: "NATIONS", rowOffset: 0, rowCount: 1 }],
  highlightedIds: [],
  asOfMs: 0,
} as const;

const SAMPLE_ENDPOINT = {
  endpoint: {
    name: "sampleranking",
    url: "sampleRanking",
    desc: "sample",
    args: { known: { name: "known" } },
    argsLower: { known: "known" },
  },
};

const mockEndpointWrapper = vi.fn();
const mockApiFormInputs = vi.fn();

vi.mock("@/utils/RankingUtil", () => ({
  getRankingEndpoints: () => ({
    sampleranking: SAMPLE_ENDPOINT,
  }),
  humanizeEndpointLabel: (value: string) => value,
}));

vi.mock("@/components/api/apiform", () => ({
  ApiFormInputs: ({
    default_values,
    handle_response,
  }: {
    default_values?: Record<string, string | string[] | undefined>;
    handle_response?: (payload: { data: unknown; query: Record<string, string> }) => void;
  }) => {
    mockApiFormInputs({ default_values });
    return (
    <button
      type="button"
      onClick={() => handle_response?.({
        data: SAMPLE_RESULT,
        query: { known: "1" },
      })}
    >
      submit ranking
    </button>
    );
  },
}));

vi.mock("@/components/api/bulkwrapper", () => ({
  default: ({ args, children }: { args: Record<string, string>; children: (payload: { data: unknown }) => ReactNode }) => {
    mockEndpointWrapper(args);
    return <>{children({ data: SAMPLE_RESULT })}</>;
  },
}));

vi.mock("./RankingResultTable", () => ({
  RankingResultTable: ({ args }: { args: Record<string, string> }) => <div data-testid="ranking-result">{JSON.stringify(args)}</div>,
}));

describe("ranking routes", () => {
  beforeEach(() => {
    mockEndpointWrapper.mockClear();
    mockApiFormInputs.mockClear();
  });

  it("uses view picker links on the /view_ranking route", () => {
    render(
      <MemoryRouter initialEntries={["/view_ranking"]}>
        <Routes>
          <Route path="/view_ranking" element={<ViewRankingRoute />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Pick a Ranking View")).toBeTruthy();
    expect(screen.getByRole("link", { name: "sampleRanking" }).getAttribute("href")).toContain("view_ranking/sampleranking");
  });

  it("falls back to endpoint picker when the ranking key is invalid", () => {
    render(
      <MemoryRouter initialEntries={["/edit_ranking/unknown"]}>
        <Routes>
          <Route path="/edit_ranking/:type" element={<EditRankingRoute />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Pick a Ranking Option")).toBeTruthy();
    expect(screen.getByRole("link", { name: "sampleRanking" }).getAttribute("href")).toContain("edit_ranking/sampleranking");
  });

  it("renders editor preview after submit and links to the shareable view", () => {
    render(
      <MemoryRouter initialEntries={["/edit_ranking/sampleranking"]}>
        <Routes>
          <Route path="/edit_ranking/:type" element={<EditRankingRoute />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /submit ranking/i }));

    const shareLink = screen.getByRole("link", { name: /open shareable view/i });
    expect(shareLink.getAttribute("href")).toContain("view_ranking/sampleranking?known=1");
    expect(screen.getByTestId("ranking-result").textContent).toContain("known");
  });

  it("uses filtered query args as edit form defaults", () => {
    window.location.hash = "#/edit_ranking/sampleranking?known=1&unknown=2";

    render(
      <MemoryRouter initialEntries={["/edit_ranking/sampleranking"]}>
        <Routes>
          <Route path="/edit_ranking/:type" element={<EditRankingRoute />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(mockApiFormInputs).toHaveBeenCalledWith({ default_values: { known: "1" } });
  });

  it("loads view args from query string and filters out unknown args", () => {
    window.location.hash = "#/view_ranking/sampleranking?known=1&unknown=2";

    render(
      <MemoryRouter initialEntries={["/view_ranking/sampleranking"]}>
        <Routes>
          <Route path="/view_ranking/:type" element={<ViewRankingRoute />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(mockEndpointWrapper).toHaveBeenCalledWith({ known: "1" });
    expect(screen.getByRole("link", { name: /edit/i }).getAttribute("href")).toContain("edit_ranking/sampleranking?known=1");
    expect(screen.getByTestId("ranking-result").textContent).toContain("known");
    expect(screen.getByTestId("ranking-result").textContent).not.toContain("unknown");
  });
});
