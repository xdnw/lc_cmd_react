import { describe, expect, it } from "vitest";

import { CMD_BROWSER_SEARCH_PARAM_KEYS } from "@/components/cmd/cmdBrowserState";
import { WAR_FINDER_ROUTE_SEARCH_PARAMS } from "@/pages/war_finder/warFinderState";

import { buildRecentPageCacheKey } from "./RecentPageKeepAlive";

describe("buildRecentPageCacheKey", () => {
  const commandBrowserPolicy = {
    mode: "recent" as const,
    ignoredSearchParams: CMD_BROWSER_SEARCH_PARAM_KEYS,
  };
  const warFinderPolicy = {
    mode: "recent" as const,
    ignoredSearchParams: WAR_FINDER_ROUTE_SEARCH_PARAMS,
  };

  it("treats command browser url state as the same cached page", () => {
    expect(buildRecentPageCacheKey("/commands", "", commandBrowserPolicy)).toBe(
      buildRecentPageCacheKey(
        "/commands",
        "?q=alpha&filters=1&hasArgs=1&roles=member&requiredArgs=user&tri_role=1",
        commandBrowserPolicy,
      ),
    );
  });

  it("still includes unrelated search params in the cache identity", () => {
    expect(buildRecentPageCacheKey("/commands", "", commandBrowserPolicy)).not.toBe(
      buildRecentPageCacheKey("/commands", "?view=compact", commandBrowserPolicy),
    );
  });

  it("treats war finder selector and query-nation state as the same cached page", () => {
    expect(buildRecentPageCacheKey("/raid/189573", "", warFinderPolicy)).toBe(
      buildRecentPageCacheKey("/raid/189573", "?selector=nation:Borg&nation=Rose", warFinderPolicy),
    );
  });

  it("still distinguishes unrelated war finder search params", () => {
    expect(buildRecentPageCacheKey("/raid/189573", "", warFinderPolicy)).not.toBe(
      buildRecentPageCacheKey("/raid/189573", "?view=compact", warFinderPolicy),
    );
  });
});