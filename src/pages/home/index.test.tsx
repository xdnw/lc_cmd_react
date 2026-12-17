import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Home from "./index";
import { buildWarsConflictsUrl } from "@/lib/warsFrontend";
import { resourcePriceHref } from "@/pages/view_table/resourcePriceModel";

const { useSessionMock, openBrowser, openCommand } = vi.hoisted(() => ({ useSessionMock: vi.fn(), openBrowser: vi.fn(), openCommand: vi.fn() }));

vi.mock("@/components/api/SessionContext", () => ({
    useSession: useSessionMock,
}));

vi.mock("@/components/cmd/CommandLauncherContext", () => ({
    useCommandLauncher: () => ({ openBrowser, openCommand }),
}));

vi.mock("@/pages/login_picker", () => ({
    default: () => <div role="alert">Existing account transition notice and recovery</div>,
}));

function renderHome(state?: { authNotice: string }) {
    return render(
        <MemoryRouter initialEntries={[{ pathname: "/home", state }]}>
            <Home />
        </MemoryRouter>,
    );
}

describe("Public Home", () => {
    beforeEach(() => {
        useSessionMock.mockReturnValue({ session: null, scopePending: false, scopeUnavailable: false });
        openBrowser.mockReset();
        openCommand.mockReset();
    });
    it("offers all independent tools without requiring an identity", () => {
        renderHome();

        const tools = within(screen.getByRole("region", { name: "Public tools" }));
        expect(tools.getByRole("link", { name: /^Alliances/ }).getAttribute("href")).toBe("/alliances");
        expect(tools.getByRole("link", { name: /^Alliance Conflicts/ }).getAttribute("href")).toBe(buildWarsConflictsUrl());
        expect(tools.getByRole("link", { name: /^Raid targets/ }).getAttribute("href")).toBe("/raid");
        expect(tools.getByRole("link", { name: /^Treaty History/ }).getAttribute("href")).toBe("https://treaty.locutus.link");
        expect(tools.getByRole("link", { name: /^Trade prices/ }).getAttribute("href")).toBe(resourcePriceHref());
        expect(tools.getByRole("link", { name: /^Tables/ }).getAttribute("href")).toBe("/custom_table");
        expect(tools.getByRole("link", { name: /^Charts/ }).getAttribute("href")).toBe("/edit_graph");
        expect(tools.getByRole("link", { name: /^Rankings/ }).getAttribute("href")).toBe("/edit_ranking");
        expect(tools.getByRole("link", { name: /^Multi Checker/ }).getAttribute("href")).toBe("/multi-patterns");
        expect(tools.getByRole("link", { name: /^Command Browser/ }).getAttribute("href")).toBe("/commands");
        expect(tools.getByRole("link", { name: /^Status/ }).getAttribute("href")).toBe("/status");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByRole("link", { name: /Your alliance/ })).toBeNull();
    });

    it("finds a public tool by intent and actual commands without executing anything on search", () => {
        renderHome();
        const search = screen.getByRole("searchbox", { name: "Find a tool or command" });
        fireEvent.change(search, { target: { value: "treaties" } });
        expect(screen.getByRole("link", { name: /^Treaty History/ })).toBeTruthy();
        expect(screen.queryByRole("link", { name: /^Raid targets/ })).toBeNull();

        fireEvent.change(search, { target: { value: "current and past alliance war statistics" } });
        expect(screen.getByRole("link", { name: /^Alliance Conflicts/ })).toBeTruthy();
        expect(openBrowser).not.toHaveBeenCalled();

        fireEvent.change(search, { target: { value: "infrastructure cost" } });
        const result = screen.getByRole("button", { name: "/infra cost" });
        expect(openCommand).not.toHaveBeenCalled();
        fireEvent.click(result);
        expect(openCommand).toHaveBeenCalledWith("infra cost", {}, null);
        fireEvent.click(screen.getByRole("button", { name: "Browse commands" }));
        expect(openBrowser).toHaveBeenCalledWith({ query: "infrastructure cost" });

        fireEvent.change(search, { target: { value: "unrecognizedqzx" } });
        expect(screen.getByText("No matching tools or commands")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
        expect(screen.getByRole("region", { name: "Public tools" })).toBeTruthy();
        expect(document.activeElement).toBe(search);
        expect(screen.getByRole("link", { name: "Command Browser" })).toBeTruthy();
    });

    it.each([
        ["raid finder", "Raid targets", "/raid"],
        ["war targets", "War targets", "/war"],
        ["damage finder", "Damage targets", "/damage"],
        ["espionage targets", "Spy targets", "/spy"],
    ])("finds the existing target search for %s from Home", (query, label, href) => {
        renderHome();
        fireEvent.change(screen.getByRole("searchbox", { name: "Find a tool or command" }), { target: { value: query } });
        expect(screen.getByRole("link", { name: new RegExp("^" + label) }).getAttribute("href")).toBe(href);
        expect(openCommand).not.toHaveBeenCalled();
    });

    it.each([
        ["tax rates", "Taxes", "/tax_expenses"],
        ["tax history", "Taxes over time", "/tax_expenses/by_time"],
        ["grant requests", "Grant requests", "/grant_requests"],
        ["bank records", "My transactions", "/records"],
        ["my bank", "My Bank", "/balance"],
        ["guild settings", "Server Settings", "/settings"],
        ["discord roles", "Roles", "/roles"],
        ["coalitions", "Coalitions", "/coalitions"],
        ["assignment sheets", "Assignment Sheets", "/war/assignments"],
        ["blitz", "Blitz Planner", "/war/blitz"],
        ["nation lookup", "Nation lookup", "/nation"],
        ["roster", "Members & applicants", "/members"],
    ])("finds the real activity for %s without adding it to the public directory", (query, label, href) => {
        useSessionMock.mockReturnValue({ session: { guild: "42" }, scopePending: false, scopeUnavailable: false });
        renderHome();
        expect(screen.queryByRole("link", { name: new RegExp("^" + label + " ") })).toBeNull();
        fireEvent.change(screen.getByRole("searchbox", { name: "Find a tool or command" }), { target: { value: query } });
        const results = within(screen.getByRole("region", { name: "Matching tools" }));
        const link = results.getAllByRole("link").find(link => link.getAttribute("href") === href);
        expect(link?.textContent).toMatch(new RegExp("^" + label));
        expect(openCommand).not.toHaveBeenCalled();
    });

    it("routes a search hit requiring a server through the existing selection flow", () => {
        renderHome();
        const search = screen.getByRole("searchbox", { name: "Find a tool or command" });
        fireEvent.change(search, { target: { value: "grant requests" } });
        const link = screen.getByRole("link", { name: /^Grant requests/ });
        const url = new URL(link.getAttribute("href")!, "https://example.invalid");
        expect(url.pathname).toBe("/guild_select");
        expect(url.searchParams.get("returnTo")).toBe("/grant_requests");
        fireEvent.change(search, { target: { value: "/tax" } });
        expect(screen.queryByRole("region", { name: "Matching tools" })).toBeNull();
        expect(openCommand).not.toHaveBeenCalled();
    });

    it("preserves the signed-in alliance shortcut without replacing public discovery", () => {
        useSessionMock.mockReturnValue({
            session: { nation_valid: true, alliance: 11, alliance_name: "Alpha" },
            scopePending: false,
            scopeUnavailable: false,
        });
        renderHome();
        expect(screen.getByRole("link", { name: "Your alliance: Alpha" }).getAttribute("href")).toBe("/alliance/11");
        expect(screen.getByRole("link", { name: /^Raid targets/ })).toBeTruthy();
    });

    it("retains the existing recovery surface after a failed account transition", () => {
        renderHome({ authNotice: "logout-failed" });

        expect(screen.getByRole("alert")).toBeTruthy();
        expect(screen.getByRole("region", { name: "Public tools" })).toBeTruthy();
    });
});
