/* eslint-disable react/jsx-no-bind, react-perf/jsx-no-new-function-as-prop */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { createMemoryRouter, RouterProvider, useLocation, useNavigate, useSearchParams } from "react-router";
import { describe, expect, it } from "vitest";

import type { AppRouteConfig } from "@/appRoutes";
import { WAR_FINDER_ROUTE_SEARCH_PARAMS } from "@/pages/war_finder/warFinderState";

import RecentPageKeepAlive from "./RecentPageKeepAlive";

function FinderHarness() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedOption, setSelectedOption] = useState("Applicants 7d");

  return (
    <div>
      <div data-testid="selected-option">{selectedOption}</div>
      <div data-testid="selector">{searchParams.get("selector") ?? "*"}</div>
      <div data-testid="query-nation">{searchParams.get("nation") ?? ""}</div>
      <button type="button" onClick={() => setSelectedOption("Beige")}>Select Beige</button>
      <button
        type="button"
        onClick={() => {
          setSearchParams(new URLSearchParams("selector=*"), { replace: true });
        }}
      >
        Set Selector Preset
      </button>
      <button
        type="button"
        onClick={() => {
          setSearchParams(new URLSearchParams("nation=Rose"), { replace: true });
        }}
      >
        Set Query Nation
      </button>
    </div>
  );
}

const finderRouteConfig: AppRouteConfig = {
  path: "/finder",
  element: async () => ({ default: FinderHarness }),
  protected: false,
  cachePolicy: {
    mode: "recent",
    ignoredSearchParams: WAR_FINDER_ROUTE_SEARCH_PARAMS,
  },
};

describe("RecentPageKeepAlive finder integration", () => {
  it("keeps local page state when selector and query-nation search params change", async () => {
    const router = createMemoryRouter([
      {
        path: "/",
        element: <RecentPageKeepAlive routeConfigs={[finderRouteConfig]} />,
        children: [
          {
            path: "finder",
            element: <FinderHarness />,
          },
        ],
      },
    ], {
      initialEntries: ["/finder?selector=nation:Borg"],
    });

    render(<RouterProvider router={router} />);

    fireEvent.click(screen.getByRole("button", { name: /select beige/i }));
    expect(screen.getByTestId("selected-option").textContent).toBe("Beige");

    fireEvent.click(screen.getByRole("button", { name: /set selector preset/i }));

    await waitFor(() => {
      expect(screen.getByTestId("selector").textContent).toBe("*");
    });
    expect(screen.getByTestId("selected-option").textContent).toBe("Beige");

    fireEvent.click(screen.getByRole("button", { name: /set query nation/i }));

    await waitFor(() => {
      expect(screen.getByTestId("query-nation").textContent).toBe("Rose");
    });
    expect(screen.getByTestId("selected-option").textContent).toBe("Beige");
  });
});

function HistoryDraftHarness() {
  const [params,setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [draft,setDraft] = useState("Unchanged");
  return <>
    <div role="status">{draft}: {params.get("attackers")}</div>
    <button onClick={()=>setDraft("Reviewed")}>Review draft</button>
    <button onClick={()=>setParams(new URLSearchParams("attackers=new"),{replace:true,state:{lcHistoryEntryKey:location.state?.lcHistoryEntryKey ?? location.key}})}>Commit selector</button>
    <button onClick={()=>navigate("/blitz?attackers=other")}>Open another Blitz</button>
    <button onClick={()=>navigate(-1)}>Go back</button>
  </>;
}

it("retains a replaced draft history entry without reusing it for independent navigation", async () => {
  const config: AppRouteConfig = {
    path: "/blitz", element: async ()=>({default:HistoryDraftHarness}), protected:false,
    cachePolicy:{mode:"recent",historyEntry:true},
  };
  const router=createMemoryRouter([{
    path:"/",element:<RecentPageKeepAlive routeConfigs={[config]}/>,children:[{path:"blitz",element:<HistoryDraftHarness/>}],
  }], {initialEntries:["/blitz?attackers=original"]});
  render(<RouterProvider router={router}/>);
  fireEvent.click(screen.getByRole("button",{name:"Review draft"}));
  fireEvent.click(screen.getByRole("button",{name:"Commit selector"}));
  await waitFor(()=>expect(screen.getByRole("status").textContent).toBe("Reviewed: new"));
  fireEvent.click(screen.getByRole("button",{name:"Open another Blitz"}));
  await waitFor(()=>expect(screen.getByRole("status").textContent).toBe("Unchanged: other"));
  fireEvent.click(screen.getByRole("button",{name:"Go back"}));
  await waitFor(()=>expect(screen.getByRole("status").textContent).toBe("Reviewed: new"));
});
