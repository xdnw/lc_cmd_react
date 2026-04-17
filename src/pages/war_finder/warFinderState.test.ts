import { describe, expect, it } from "vitest";

import {
  applyWarFinderSelector,
  parseWarFinderSearchParamState,
  writeWarFinderSearchParamState,
} from "@/pages/war_finder/warFinderState";

describe("warFinderState", () => {
  it("replaces the selector token in place instead of reordering other filters", () => {
    expect(applyWarFinderSelector("#tankpct<0.2,#soldierpct<0.4,*", "~enemies")).toBe(
      "#tankpct<0.2,#soldierpct<0.4,~enemies",
    );
  });

  it("wraps complex selectors when the template adds extra filters", () => {
    expect(applyWarFinderSelector("~enemies,#color=beige", "#cities<10,#vm_turns=0")).toBe(
      "(#cities<10,#vm_turns=0),#color=beige",
    );
  });

  it("round-trips nation and selector search params while omitting default selectors", () => {
    const searchParams = writeWarFinderSearchParamState(
      new URLSearchParams(),
      { nation: "borg", selector: "~enemies" },
      "~enemies",
    );

    expect(searchParams.get("nation")).toBe("borg");
    expect(searchParams.has("selector")).toBe(false);

    const customSearchParams = writeWarFinderSearchParamState(
      searchParams,
      { nation: "borg", selector: "*" },
      "~enemies",
    );

    expect(parseWarFinderSearchParamState(customSearchParams)).toEqual({
      nation: "borg",
      selector: "*",
    });
  });
});