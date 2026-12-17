import { describe, expect, it } from "vitest";

import {
  buildContextPreservedTo,
  getSafeReturnTo,
  getActivityReturnTo,
} from "@/components/layout/contextPreservingNavigation";

describe("buildContextPreservedTo", () => {
  it("preserves only the requested search params when the target does not already define them", () => {
    const result = buildContextPreservedTo({
      to: "/records?view=compact",
      currentSearch: "?page=3&scope=all&ignored=nope",
      preserveSearchParams: ["page", "scope"],
      hasGuild: true,
    });

    expect(result).toEqual({
      pathname: "/records",
      search: "?view=compact&page=3&scope=all",
    });
  });

  it("lets explicit target and additional params override preserved values", () => {
    const result = buildContextPreservedTo({
      to: "/commands?q=existing",
      currentSearch: "?q=current&scope=all",
      preserveSearchParams: ["q", "scope"],
      additionalSearchParams: {
        q: "replacement",
        scope: ["guild", "alliance"],
      },
      hasGuild: true,
    });

    expect(result).toEqual({
      pathname: "/commands",
      search: "?q=replacement&scope=guild&scope=alliance",
    });
  });

  it("routes through guild select when a guild is required but missing", () => {
    const result = buildContextPreservedTo({
      to: "/balance?tab=summary",
      currentSearch: "?scope=all",
      preserveSearchParams: ["scope"],
      requireGuild: true,
      hasGuild: false,
    });

    expect(result).toEqual({
      pathname: "/guild_select",
      search: "?returnTo=%2Fbalance",
    });
  });
});

describe("getSafeReturnTo", () => {
  it("accepts internal absolute paths", () => {
    expect(getSafeReturnTo("/records?page=2")).toBe("/records?page=2");
  });

  it("rejects protocol-relative or external destinations", () => {
    expect(getSafeReturnTo("//example.com")).toBeNull();
    expect(getSafeReturnTo("https://example.com")).toBeNull();
    expect(getSafeReturnTo("records?page=2")).toBeNull();
  });
});

describe("activity return target", () => {
  it("keeps legitimate activities and independent public subjects, not old scope", () => {
    expect(getActivityReturnTo("/raid/123?selector=private")).toBe("/raid");
    expect(getActivityReturnTo("/multi_v2/123?update=true")).toBe("/multi_v2/123");
    expect(getActivityReturnTo("/announcement/42?note=private")).toBe("/announcements");
    expect(getActivityReturnTo("/balance/deposits?amount=5")).toBe("/balance");
    expect(getActivityReturnTo("/command/me?apiKey=secret")).toBe("/command/me");
    expect(getActivityReturnTo("/view_command/not-a-real-command?token=secret")).toBe("/commands");
    expect(getActivityReturnTo("/war/blitz?attackers=private")).toBe("/war/blitz");
    expect(getActivityReturnTo("/temporary-conflicts")).toBe("/temporary-conflicts");
  });

  it.each(["//example.com", "/\\example.com", "/%2fexample.com", "/../balance", "/login/secret",
    "/oauth2", "/guild_select?returnTo=/balance", "/plans/home", "/unknown"])("rejects %s", value => {
    expect(getActivityReturnTo(value)).toBeNull();
  });
});
