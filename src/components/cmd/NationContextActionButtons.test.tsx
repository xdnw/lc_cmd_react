import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { beginScopeTransition, finishScopeTransition } from "@/lib/sessionScope";
import { SelectedNationActionsButton } from "./NationContextActionButtons";

vi.mock("@/components/api/SessionContext", () => ({ useSession: () => ({ session: { guild: "1" } }) }));
vi.mock("./CommandLauncherContext", () => ({ useCommandLauncher: () => ({ openCommand: vi.fn() }) }));
vi.mock("./InterviewActions", () => ({ InterviewActions: () => null }));
vi.mock("@/pages/a2/nation/MultiCheckLink", () => ({ default: () => null }));

describe("checked action chooser", () => {
    it("keeps the chooser and search on equivalent checked ids, invalidates a changed selection", () => {
        const action = <button>Prepare transfer sheet</button>;
        const show = (ids: number[], disabled = false) => <SelectedNationActionsButton ids={ids} disabled={disabled} contextActions={action} />;
        const { rerender } = render(show([1, 2]));
        fireEvent.click(screen.getByRole("button", { name: "Actions for selected nations" }));
        const search = screen.getByRole("combobox", { name: "Search selected actions" });
        fireEvent.change(search, { target: { value: "transfer" } });
        rerender(show([2, 1]));
        expect(screen.getByRole("combobox", { name: "Search selected actions" })).toBe(search);
        expect((search as HTMLInputElement).value).toBe("transfer");
        expect(screen.getByRole("button", { name: "Prepare transfer sheet" })).toBeTruthy();
        rerender(show([1, 3]));
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(show([1, 2]));
        expect(screen.queryByRole("dialog")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Actions for selected nations" }));
        rerender(show([1, 2], true));
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(show([1, 2]));
        expect(screen.queryByRole("dialog")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Actions for selected nations" }));
        expect(screen.getByRole("dialog")).toBeTruthy();
        act(() => { const generation = beginScopeTransition(); finishScopeTransition(generation); });
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
