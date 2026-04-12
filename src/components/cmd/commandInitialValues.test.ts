import { describe, expect, it } from "vitest";

import { resolveKnownCommandInitialValues } from "@/components/cmd/commandInitialValues";

describe("resolveKnownCommandInitialValues", () => {
  it("remaps aliases and drops unknown values for the raid command", () => {
    expect(
      resolveKnownCommandInitialValues(
        ["war", "find", "raid"],
        {
          nations: "*,#position<=1",
          num_results: "25",
          nation: "189573",
          weak_ground: "true",
        },
        {
          nations: "targets",
          num_results: "numResults",
          weak_ground: "weakground",
        },
      ),
    ).toEqual({
      targets: "*,#position<=1",
      numResults: "25",
      weakground: "true",
    });
  });

  it("keeps direct command args and remaps page-specific actor args for the unprotected command", () => {
    expect(
      resolveKnownCommandInitialValues(
        ["war", "find", "unprotected"],
        {
          nation: "189573",
          nations: "*",
          num_results: "25",
          includeAllies: "true",
          ignoreODP: "true",
        },
        {
          nation: "nationsToBlitzWith",
          nations: "targets",
          num_results: "numResults",
        },
      ),
    ).toEqual({
      nationsToBlitzWith: "189573",
      targets: "*",
      numResults: "25",
      includeAllies: "true",
      ignoreODP: "true",
    });
  });
});