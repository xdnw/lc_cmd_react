import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { pack } from "msgpackr";
import { afterEach, describe, expect, it, vi } from "vitest";

import FinderNationInspect from "./FinderNationInspect";

const { openCommand, showDialog } = vi.hoisted(() => ({
    openCommand: vi.fn(),
    showDialog: vi.fn(),
}));

vi.mock("@/components/layout/DialogContext", () => ({
    useDialog: () => ({ showDialog }),
}));
vi.mock("@/components/cmd/CommandLauncherContext", () => ({
    useCommandLauncher: () => ({ openCommand }),
}));

function commandResponse(message: object): Response {
    const payload = pack(message);
    const bytes = new Uint8Array(4 + payload.length);
    new DataView(bytes.buffer).setUint32(0, payload.length, false);
    bytes.set(payload, 4);
    return new Response(bytes);
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

describe("FinderNationInspect", () => {
    it("looks up exactly the chosen public nation and retains access to full /who options", async () => {
        const fetchMock = vi.fn<(url: string) => Promise<Response>>().mockResolvedValue(commandResponse({
            id: "test-1",
            embeds: [{ title: "Bracken March", description: "**Units:** Now/Remaining Buy/Cap" }],
            buttons: [{ label: "Counter", cmd: '={"":"war counter nation","counterWith":"AA:42"}' }],
        }));
        vi.stubGlobal("fetch", fetchMock);
        render(
            <>
                <FinderNationInspect id={80} nation="Other target" />
                <FinderNationInspect id={81} nation="Bracken March" />
            </>,
        );
        expect(fetchMock).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "Inspect Bracken March" }));
        const dialog = screen.getByRole("dialog", { name: "Inspect Bracken March" });
        await within(dialog).findByText("Bracken March");
        const requested = new URL(fetchMock.mock.calls[0][0]);
        expect(requested.pathname.endsWith("/sse/who")).toBe(true);
        expect([...requested.searchParams.entries()]).toEqual([["nationOrAlliances", "nation:81"]]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(within(dialog).getByText("Units:")).toBeTruthy();
        expect(within(dialog).queryByRole("button", { name: "Counter" })).toBeNull();
        expect(within(dialog).getByRole("link", { name: "Open in P&W" }).getAttribute("href"))
            .toBe("https://politicsandwar.com/nation/id=81");

        fireEvent.click(within(dialog).getByRole("button", { name: "More options" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(openCommand).toHaveBeenCalledWith("who", { nationOrAlliances: "nation:81" }, null);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: "Inspect Other target" })).toBeTruthy();
    });

    it("shows a failed read in the same view rather than reporting success or opening another dialog", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(commandResponse({
            error: "Nation unavailable",
            title: "Lookup error",
        })));
        render(<FinderNationInspect id={99} nation="Unavailable" />);
        fireEvent.click(screen.getByRole("button", { name: "Inspect Unavailable" }));
        const dialog = screen.getByRole("dialog", { name: "Inspect Unavailable" });
        expect((await within(dialog).findByRole("alert")).textContent).toContain("Nation unavailable");
        expect(showDialog).not.toHaveBeenCalled();
        expect(await within(dialog).findByRole("button", { name: "Retry" })).toBeTruthy();
    });
});
