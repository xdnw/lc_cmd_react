import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DialogProvider, useDialog } from "./DialogContext";
function Draft() {
    const [draft, setDraft] = useState("");
    const { showDialog } = useDialog();
    return <>
        <input aria-label="Draft" value={draft} onChange={event => setDraft(event.currentTarget.value)} />
        <button onClick={() => showDialog("Command result", "Review response", { openInNewTab: true })}>Run</button>
    </>;
}
function Open() {
    const { showDialog } = useDialog();
    return <button onClick={() => showDialog("Command form", <Draft />)}>Open</button>;
}
describe("command dialog continuity", () => {
    it("retains the edited draft while a result tab is open and when it is closed", async () => {
        render(<DialogProvider><Open /></DialogProvider>);
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
        fireEvent.change(screen.getByRole("textbox", { name: "Draft" }), { target: { value: "reviewed arguments" } });
        fireEvent.click(screen.getByRole("button", { name: "Run" }));
        expect(screen.getByText("Review response")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        await waitFor(() => expect((screen.getByRole("textbox", { name: "Draft" }) as HTMLInputElement).value).toBe("reviewed arguments"));
    });
});
