import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WarRoomContinuation, { WarRoomPanel, exactRoomParticipants, nationUrl } from "./WarRoomContinuation";

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@/components/cmd/CommandActionButton", () => ({
    default: ({ command, args, label, disabled, buttonRef, onStart }: {
        command: string[]; args: Record<string, string>; label: string; disabled?: boolean; buttonRef?: React.Ref<HTMLButtonElement>; onStart?: () => void;
    }) => <button ref={buttonRef} disabled={disabled} onClick={() => { onStart?.(); run(command.join(" "), args); }}>{label}</button>,
}));
vi.mock("@/components/cmd/QueryComponent", () => ({
    default: ({ setOutputValue }: { setOutputValue: (key: string, value: string) => void }) =>
        <div>
            <button onClick={() => setOutputValue("attackers", "21,22,23,24")}>Select four nations</button>
            <button onClick={() => setOutputValue("attackers", "~allies")}>Select broad group</button>
            <button onClick={() => setOutputValue("attackers", "77,21")}>Select enemy too</button>
        </div>,
}));

describe("selected opponent war-room continuation", () => {
    beforeEach(() => run.mockClear());

    it("qualifies individual nation IDs so stale IDs cannot resolve as alliances; rejects other selectors", () => {
        expect(exactRoomParticipants("21,nation:22,21,https://politicsandwar.com/nation/id=23", 77)).toEqual([21,22,23].map(nationUrl));
        expect(exactRoomParticipants("21,~allies", 77)).toBeNull();
        expect(exactRoomParticipants("21,77", 77)).toBeNull();
        expect(exactRoomParticipants("21,AA:22", 77)).toBeNull();
        expect(exactRoomParticipants("", 77)).toEqual([]);
    });

    it("never runs on open, editor toggle or selection; sends exact enemy and all deliberately selected nations only on submit", async () => {
        const user = userEvent.setup();
        render(<WarRoomContinuation enemyId={77} enemyName="Iron Shoals" />);
        await user.hover(screen.getByRole("button", { name: "War room" }));
        expect(run).not.toHaveBeenCalled();
        await user.click(screen.getByRole("button", { name: "War room" }));
        const dialog = screen.getByRole("dialog", {name: "War room · Iron Shoals"});
        expect(run).not.toHaveBeenCalled();
        await user.click(within(dialog).getByRole("button", { name: "Find rooms" }));
        expect(run).toHaveBeenLastCalledWith("war room list", { nation: nationUrl(77) });
        await user.click(within(dialog).getByRole("button", { name: "Create / add participants" }));
        const create = await within(dialog).findByRole("button", { name: "Review room update" });
        expect((create as HTMLButtonElement).disabled).toBe(true);
        await user.click(within(dialog).getByRole("button", { name: "Select broad group" }));
        expect((create as HTMLButtonElement).disabled).toBe(true);
        await user.click(within(dialog).getByRole("button", { name: "Select enemy too" }));
        expect((create as HTMLButtonElement).disabled).toBe(true);
        await user.click(within(dialog).getByRole("button", { name: "Select four nations" }));
        await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
        expect(run).toHaveBeenCalledTimes(1);
        await user.click(within(dialog).getByRole("button", {name:"Create / add participants"}));
        await user.click(within(dialog).getByRole("button", {name:"Create / add participants"}));
        expect((create as HTMLButtonElement).disabled).toBe(false);
        await user.click(create);
        expect(run).toHaveBeenLastCalledWith("war room create", expect.objectContaining({
            enemy: nationUrl(77), attackers: [21,22,23,24].map(nationUrl).join(","), max: "4",
        }));
        const args = run.mock.calls[run.mock.calls.length - 1]?.[1];
        for (const key of ["force", "pingMembers", "sendMail", "skipAddMembers"]) expect(String(args[key]).toLowerCase()).not.toBe("true");
    });
    it("seeds exact returned IDs without an invocation and explicitly replaces only participants", async () => {
        const user = userEvent.setup();
        const first = [{id:21, name:"First"}, {id:22, name:"Second"}];
        const next = [{id:23, name:"Third"}];
        const { rerender } = render(<WarRoomPanel enemyId={77} seed={first} />);
        expect(screen.getByText("2 selected")).toBeTruthy();
        expect(run).not.toHaveBeenCalled();
        const review = screen.getByRole("button", { name: "Review room update" });
        expect((review as HTMLButtonElement).disabled).toBe(false);
        await user.click(screen.getByRole("checkbox",{name:"Ping on Discord"}));
        rerender(<WarRoomPanel enemyId={77} seed={next} />);
        expect(screen.getByText("Selected counters: Third")).toBeTruthy();
        expect(screen.getByText("2 selected")).toBeTruthy();
        expect((review as HTMLButtonElement).disabled).toBe(true);
        await user.click(screen.getByRole("button",{name:"Keep room draft"}));
        expect(screen.getByText("2 selected")).toBeTruthy();
        expect((review as HTMLButtonElement).disabled).toBe(false);
        rerender(<WarRoomPanel enemyId={77} seed={[...next]} />);
        await user.click(screen.getByRole("button",{name:"Replace participants"}));
        expect(screen.getByText("1 selected")).toBeTruthy();
        expect((screen.getByRole("checkbox",{name:"Ping on Discord"}) as HTMLInputElement).checked).toBe(true);
        expect(run).not.toHaveBeenCalled();
        await user.click(screen.getByRole("checkbox",{name:"Ping on Discord"}));
        await user.click(review);
        expect(run).toHaveBeenLastCalledWith("war room create", expect.objectContaining({
            enemy: nationUrl(77), attackers: nationUrl(23), max: "1",
        }));
    });

});
