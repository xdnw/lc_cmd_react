import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { routeConfigs } from "@/appRoutes";
import SidebarNav from "./SidebarNav";
import { buildPrimarySidebarConfig } from "./primarySidebar";

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({ session: null }),
}));

function CurrentSidebar() {
  const { pathname } = useLocation();
  const config = buildPrimarySidebarConfig(routeConfigs, pathname);
  return config ? <SidebarNav config={config} /> : null;
}

describe("Primary navigation", () => {
  it("discloses all routes by category, keeps the current section open, and preserves route binding", () => {
    render(<MemoryRouter initialEntries={["/home"]}><CurrentSidebar /></MemoryRouter>);
    const nav = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    const member = nav.getByRole("button", { name: "Member" });
    const war = nav.getByRole("button", { name: "War" });

    expect(member.getAttribute("aria-expanded")).toBe("false");
    expect(nav.queryByRole("link", { name: "My Bank" })).toBeNull();
    fireEvent.click(member);
    expect(nav.getByRole("link", { name: "My Bank" }).getAttribute("href")).toBe("/guild_select?returnTo=%2Fbalance");
    fireEvent.click(war);
    expect(nav.getByRole("link", { name: "Blitz Planner" }).getAttribute("href")).toBe("/war/blitz");
    fireEvent.click(nav.getByRole("link", { name: "Raid targets" }));

    expect(nav.getByRole("link", { name: "Raid targets" }).getAttribute("aria-current")).toBe("location");
    expect(nav.getByRole("link", { name: "Blitz Planner" })).toBeTruthy();
    expect(nav.getByRole("link", { name: "My Bank" })).toBeTruthy();
    fireEvent.click(nav.getByRole("button", { name: "Member" }));
    expect(nav.queryByRole("link", { name: "My Bank" })).toBeNull();
    expect(nav.getByRole("link", { name: "Raid targets" })).toBeTruthy();
  });
});
