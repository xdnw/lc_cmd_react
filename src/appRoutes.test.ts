import { describe, expect, it } from "vitest";

import {
  buildNavbarIconItems,
  buildAppSidebarSections,
  buildSectionHeaderTabs,
  getAppRouteLabel,
  resolveAppRouteConfig,
  routeConfigs,
} from "@/appRoutes";
import { WAR_FINDER_ROUTE_SEARCH_PARAMS } from "@/pages/war_finder/warFinderState";

describe("appRoutes shared header metadata", () => {
  it("uses explicit route labels for canonical, alias, and detail routes", () => {
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/settings"))).toBe("Server Settings");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/server/roles"))).toBe("Role Management");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/announcement"))).toBe("Announcements");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/announcement/123"))).toBe("Announcement");
    expect(getAppRouteLabel(resolveAppRouteConfig(routeConfigs, "/balance/checking"))).toBe("Holdings");
  });

  it("builds member tabs from visible section routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/balance/checking");

    expect(tabs.map((tab) => tab.label)).toEqual(["Member Overview", "Announcements", "Holdings"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/balance");
  });

  it("reuses canonical tabs for detail routes in the same section", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/temporary-conflicts");

    expect(tabs.map((tab) => tab.label)).toEqual(["Tables", "Chart Viewer", "Rankings", "Conflicts"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/conflicts");
  });

  it("builds server tabs from visible server routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/coalitions");

    expect(tabs.map((tab) => tab.label)).toEqual(["Server Settings", "Roles", "Coalitions"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/coalitions");
  });

  it("builds economy tabs from visible economy routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/tax_expenses/by_time");

    expect(tabs.map((tab) => tab.label)).toEqual(["Ledger", "Tax Expenses", "By Time"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/tax_expenses/by_time");
  });

  it("builds war tabs from visible war routes", () => {
    const tabs = buildSectionHeaderTabs(routeConfigs, "/war/blitz");

    expect(tabs.map((tab) => tab.label)).toEqual(["War Finder", "Blitz Planner", "Raid Finder", "Damage Finder", "Spy Targets"]);
    expect(tabs.find((tab) => tab.active)?.to).toBe("/war/blitz");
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
      "Holdings",
      "Ledger",
      "Tax Expenses",
      "By Time",
      "War Finder",
      "Blitz Planner",
      "Raid Finder",
      "Damage Finder",
      "Spy Targets",
      "Tables",
      "Chart Viewer",
      "Rankings",
      "Conflicts",
      "Multi Checker",
      "Server Settings",
      "Roles",
      "Coalitions",
      "Command Browser",
    ]);
    expect(labels).not.toContain("Guild Select");
    expect(labels).not.toContain("Command");
    expect(labels).not.toContain("Command Preview");
  });

  it("maps chart, rankings, and multi detail flows back to canonical sidebar entries", () => {
    expect(buildAppSidebarSections(routeConfigs, "/view_graph/score")).toContainEqual(
      expect.objectContaining({
        label: "Stats",
        active: true,
        items: expect.arrayContaining([
          expect.objectContaining({
            label: "Chart Viewer",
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
            to: "/multi_v2",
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
            to: "/multi_v2",
            active: true,
          }),
        ]),
      }),
    );
  });
});
