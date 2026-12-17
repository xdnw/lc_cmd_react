import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const endpointMock = vi.fn();
vi.mock("./index", () => ({ default: () => <div>Review command arguments</div> }));
vi.mock("../commands", () => ({ default: () => <div>Command list</div> }));
vi.mock("@/components/api/bulkwrapper", () => ({
    default: () => { endpointMock(); return null; },
}));

import ViewCommandPage from "./view_command";

describe("command preview URLs", () => {
    it("requires deliberate review instead of executing a pasted viewable command", () => {
        render(<MemoryRouter initialEntries={["/view_command/tax%20listrequiredtaxrates?sheet=fixture-sheet"]}>
            <Routes><Route path="/view_command/:command" element={<ViewCommandPage />} /></Routes>
        </MemoryRouter>);
        expect(screen.getByText("Review command arguments")).toBeTruthy();
        expect(endpointMock).not.toHaveBeenCalled();
    });
});
