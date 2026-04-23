import { describe, expect, it } from "vitest";

import {
  applyWarFinderAllies,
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

  it("replaces allies coalition placeholders in target templates", () => {
    expect(applyWarFinderAllies("~enemies,#fighting(~allies)", "*")).toBe(
      "~enemies,#fighting(*)",
    );
  });

  it("round-trips nation and selector search params while omitting default selectors", () => {
    const searchParams = writeWarFinderSearchParamState(
      new URLSearchParams(),
      { nation: "borg", selector: "~enemies" },
      { selector: "~enemies" },
    );

    expect(searchParams.get("nation")).toBe("borg");
    expect(searchParams.has("selector")).toBe(false);

    const customSearchParams = writeWarFinderSearchParamState(
      searchParams,
      { nation: "borg", selector: "*" },
      { selector: "~enemies" },
    );

    expect(parseWarFinderSearchParamState(customSearchParams)).toEqual({
      nation: "borg",
      selector: "*",
    });
  });

  it("round-trips allies search params while omitting default allies", () => {
    const searchParams = writeWarFinderSearchParamState(
      new URLSearchParams(),
      { nation: "borg", selector: "~enemies", allies: "~allies" },
      { selector: "~enemies", allies: "~allies" },
    );

    expect(searchParams.has("allies")).toBe(false);

    const customSearchParams = writeWarFinderSearchParamState(
      searchParams,
      { nation: "borg", selector: "~enemies", allies: "*" },
      { selector: "~enemies", allies: "~allies" },
    );

    expect(parseWarFinderSearchParamState(customSearchParams)).toEqual({
      nation: "borg",
      allies: "*",
    });
  });
});