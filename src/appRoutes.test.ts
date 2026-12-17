import { describe, expect, it } from "vitest";

import {
  buildNavbarIconItems,
  buildAppSidebarSections,
  buildSectionHeaderTabs,
  getAppRouteLabel,
  resolveAppRouteConfig,
  routeConfigs,
} from "@/appRoutes";
import { getActivityReturnTo } from "@/components/layout/contextPreservingNavigation";
import { TAX_EXPENSE_ROUTE_SEARCH_PARAMS } from "@/pages/tax_expenses/taxExpensesState";
import { WAR_FINDER_ROUTE_SEARCH_PARAMS } from "@/pages/war_finder/warFinderState";
import { resourcePriceHref } from "@/pages/view_table/resourcePriceModel";

describe("appRoutes shared header metadata", () => {
  it("uses explicit route labels for canonical, alias, and detail routes", () => {
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/settings"))).toBe("Server Settings");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/server/roles"))).toBe("Roles");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/announcement"))).toBe("Announcements");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/announcement/123"))).toBe("Announcement");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/balance/checking"))).toBe("My Bank");
  });

  it("uses the same activity label for canonical and result routes", () => {
    for (const [path, label, canonical] of [
      ["/edit_graph", "Charts", "/edit_graph"],
      ["/edit_graph/score", "Charts", "/edit_graph"],
      ["/view_graph", "Charts", "/edit_graph"],
      ["/view_graph/score", "Charts", "/edit_graph"],
      ["/edit_ranking", "Rankings", "/edit_ranking"],
      ["/view_ranking/score", "Rankings", "/edit_ranking"],
      ["/multi-patterns", "Multi Checker", "/multi-patterns"],
      ["/multi/123", "Multi Checker", "/multi-patterns"],
      ["/multi_v2", "Multi Checker", "/multi-patterns"],
      ["/multi_v2/123", "Multi Checker", "/multi-patterns"],
      ["/grant_requests", "Grant requests", "/grant_requests"],
      ["/records", "My transactions", "/records"],
      ["/settings", "Server Settings", "/settings"],
      ["/server/roles", "Roles", "/roles"],
    ]) {
      expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, path))).toBe(label);
      expect(buildSectionHeaderTabs(routeConfigs, path).find(tab => tab.active)).toMatchObject({ label, to: canonical });
    }
  });

  it("names only the actual resource price view Trade prices", () => {
    const route = resolveAppRouteConfig(routeConfigs, "/view_table");
    const market = new URL(resourcePriceHref("raws"), "https://example.invalid");
    expect(getAppRouteLabel(route, market.search)).toBe("Trade prices");
    expect(getAppRouteLabel(route, "?type=ResourceType")).toBe("Trade prices");
    expect(getAppRouteLabel(route, "?type=ResourceType&col=getname")).toBe("Table results");
    expect(getAppRouteLabel(route, "?type=DBNation&col=getname")).toBe("Table results");
    expect(getAppRouteLabel(route)).toBe("Table results");
    expect(buildSectionHeaderTabs(routeConfigs, market.pathname).find(tab => tab.active)?.to).toBe("/custom_table");
  });

  it("builds member tabs from visible section routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/balance/checking");

    expect(tabs.map((tab) => tab.label)).toEqual(["Member Overview", "Announcements", "My Bank"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/balance");
  });

  it("reuses canonical tabs for detail routes in the same section", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/temporary-conflicts");

    expect(tabs.map((tab) => tab.label)).toEqual(["Tables", "Charts", "Rankings", "Nation lookup", "Alliances", "Conflicts"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/conflicts");
  });

  it("builds server tabs from visible server routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/coalitions");

    expect(tabs.map((tab) => tab.label)).toEqual(["Server Settings", "Roles", "Coalitions"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/coalitions");
  });

  it("builds economy tabs from visible economy routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/tax_expenses/by_time");

    expect(tabs.map((tab) => tab.label)).toEqual(["Grant requests", "My transactions", "Taxes", "Taxes over time"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/tax_expenses/by_time");
  });

  it("builds war tabs from visible war routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/war/blitz");

    expect(tabs.map((tab) => tab.label)).toEqual(["War targets", "Raid targets", "Damage targets", "Spy targets", "Assignment Sheets", "Blitz Planner"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/war/blitz");
  });

  it("retains one tax time workspace across its report and presentation URL parameters", () => {
    expect(resolveAppRouteConfig(routeConfigs, "/tax_expenses/by_time")?.cachePolicy).toEqual({
      mode: "recent", ignoredSearchParams: TAX_EXPENSE_ROUTE_SEARCH_PARAMS,
    });
    expect(resolveAppRouteConfig(routeConfigs, "/tax_expenses")?.cachePolicy).toEqual({ mode: "recent" });
  });

  it("keeps the settings route in the recent-page cache", () => {
    expect(resolveAppRouteConfig(routeConfigs, "/settings")?.cachePolicy).toEqual(
      expect.objectContaining({ mode: "recent" }),
    );
  });

  it("ignores war finder url state when caching raid, war, damage, and spy pages", () => {
    expect(resolveAppRouteConfig(routeConfigs, "/war/189573")?.cachePolicy).toEqual(
      expect.objectContaining({
        mode: "recent",
        ignoredSearchParams: WAR_FINDER_ROUTE_SEARCH_PARAMS,
      }),
    );
    expect(resolveAppRouteConfig(routeConfigs, "/raid/189573")?.cachePolicy).toEqual(
      expect.objectContaining({
        mode: "recent",
        ignoredSearchParams: WAR_FINDER_ROUTE_SEARCH_PARAMS,
      }),
    );
    expect(resolveAppRouteConfig(routeConfigs, "/damage/189573")?.cachePolicy).toEqual(
      expect.objectContaining({
        mode: "recent",
        ignoredSearchParams: WAR_FINDER_ROUTE_SEARCH_PARAMS,
      }),
    );
    expect(resolveAppRouteConfig(routeConfigs, "/spy/189573")?.cachePolicy).toEqual(
      expect.objectContaining({
        mode: "recent",
        ignoredSearchParams: WAR_FINDER_ROUTE_SEARCH_PARAMS,
      }),
    );
  });

  it("exposes status as a shared navbar utility icon", () => {
    const items = buildNavbarIconItems(routeConfigs, "/status");

    expect(items).toEqual([
      expect.objectContaining({
        label: "Status",
        to: "/status",
        iconName: "Activity",
        active: true,
      }),
    ]);
  });

  it("keeps hidden flows and detail pages out of the primary sidebar", () => {
    const sections = buildAppSidebarSections(routeConfigs, "/command/test");
    const labels = sections.flatMap((section) => section.items.map((item) => item.label));

    expect(labels).toEqual([
      "Home",
      "Status",
      "Member Overview",
      "Announcements",
      "My Bank",
      "Grant requests",
      "My transactions",
      "Taxes",
      "Taxes over time",
      "War targets",
      "Raid targets",
      "Damage targets",
      "Spy targets",
      "Assignment Sheets",
      "Blitz Planner",
      "Tables",
      "Charts",
      "Rankings",
      "Nation lookup",
      "Alliances",
      "Conflicts",
      "Members & applicants",
      "Multi Checker",
      "Server Settings",
      "Roles",
      "Coalitions",
      "Command Browser",
    ]);
    expect(labels).not.toContain("Select server");
    expect(labels).not.toContain("Command");
    expect(labels).not.toContain("Command Preview");
  });

  it("places explicit public nation comparisons in Stats without changing managed roster navigation", () => {
    const managed = resolveAppRouteConfig(routeConfigs, "/members");
    const path = "/nations/AA%3A91001%2C%23position%3D1";
    const explicit = resolveAppRouteConfig(routeConfigs, path);
    expect(explicit).not.toBe(managed);
    expect(explicit?.protected).toBe(false);
    expect(explicit?.shell?.section).toBe("Stats");
    expect(getAppRouteLabel(explicit)).toBe("Compare nations");
    expect(buildSectionHeaderTabs(routeConfigs, path).find(tab => tab.active)).toMatchObject({ label: "Nation lookup", to: "/nation" });
    expect(managed?.shell?.section).toBe("Internal Affairs");
    expect(buildSectionHeaderTabs(routeConfigs, "/members").find(tab => tab.active)).toMatchObject({ label: "Members & applicants", to: "/members" });
  });

  it("keeps public alliance directory and detail under the same navigation entry", () => {
    const directory = resolveAppRouteConfig(routeConfigs, "/alliances");
    const profile = resolveAppRouteConfig(routeConfigs, "/alliance/91001");
    expect(directory?.protected).toBe(false);
    expect(directory?.navigation?.requireGuild).toBeUndefined();
    expect(getAppRouteLabel(directory)).toBe("Alliances");
    expect(getAppRouteLabel(profile)).toBe("Alliance");
    expect(buildSectionHeaderTabs(routeConfigs, "/alliance/91001").find(tab => tab.active)).toMatchObject({ label: "Alliances", to: "/alliances" });
    expect(getActivityReturnTo("/alliance/91001")).toBe("/alliance/91001");
  });

  it("resolves a public nation destination and its canonical lookup entry", () => {
    const lookup = resolveAppRouteConfig(routeConfigs, "/nation");
    const detail = resolveAppRouteConfig(routeConfigs, "/nation/92001");
    expect(detail).toBe(lookup);
    expect(detail?.protected).toBe(false);
    expect(buildSectionHeaderTabs(routeConfigs, "/nation/92001").find(tab => tab.active)?.to).toBe("/nation");
    expect(getActivityReturnTo("/nation/92001?scope=private#report")).toBe("/nation/92001");
    expect(getActivityReturnTo("/nation/2147483648")).toBe("/nation");
    expect(getActivityReturnTo("/nation/not-a-nation")).toBe("/nation");
    expect(getActivityReturnTo("/war/92001?scope=private")).toBe("/war");
  });

  it("maps chart, rankings, and multi detail flows back to canonical sidebar entries", () => {
    expect(buildAppSidebarSections(routeConfigs, "/view_graph/score")).toContainEqual(
      expect.objectContaining({
        label: "Stats",
        active: true,
        items: expect.arrayContaining([
          expect.objectContaining({
            label: "Charts",
            to: "/edit_graph",
            active: true,
          }),
        ]),
      }),
    );

    expect(buildAppSidebarSections(routeConfigs, "/view_ranking/score")).toContainEqual(
      expect.objectContaining({
        label: "Stats",
        active: true,
        items: expect.arrayContaining([
          expect.objectContaining({
            label: "Rankings",
            to: "/edit_ranking",
            active: true,
          }),
        ]),
      }),
    );

    expect(buildAppSidebarSections(routeConfigs, "/multi_v2/test-nation")).toContainEqual(
      expect.objectContaining({
        label: "Internal Affairs",
        active: true,
        items: expect.arrayContaining([
          expect.objectContaining({
            label: "Multi Checker",
            to: "/multi-patterns",
            active: true,
          }),
        ]),
      }),
    );

    expect(buildAppSidebarSections(routeConfigs, "/multi/test-nation")).toContainEqual(
      expect.objectContaining({
        label: "Internal Affairs",
        active: true,
        items: expect.arrayContaining([
          expect.objectContaining({
            label: "Multi Checker",
            to: "/multi-patterns",
            active: true,
          }),
        ]),
      }),
    );
  });
});
