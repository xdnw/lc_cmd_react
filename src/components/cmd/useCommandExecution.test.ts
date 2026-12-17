import { afterEach, describe, expect, it, vi } from "vitest";
import { pack } from "msgpackr";
import { createElement, type ReactElement } from "react";
import CommandActionButton from "./CommandActionButton";
import ConfirmCommandActionButton from "./ConfirmCommandActionButton";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

import { beginScopeTransition, finishScopeTransition, getScopeGeneration } from "@/lib/sessionScope";
import { RenderResponse, runCommand, shouldReadback, useCommandExecution } from "./useCommandExecution";

const { showDialog } = vi.hoisted(() => ({ showDialog: vi.fn() }));
vi.mock("@/components/layout/DialogContext", () => ({
    useDialog: () => ({ showDialog }),
}));
vi.mock("@/components/ui/MarkupRenderer", () => ({
    Embed: ({ json, onCommand, commandDisabled, disabledCommands }: {
        json: { content?: string; embeds?: { description?: string }[]; files?: { name: string }[]; buttons?: { label: string; cmd: string }[] };
        onCommand: (cmd: string) => void; commandDisabled?: boolean; disabledCommands?: string[];
    }) => createElement("div", null, json.content, ...(json.embeds ?? []).map((embed, i) => createElement("p", { key: i }, embed.description)), ...(json.files ?? []).map(file => createElement("span", { key: file.name }, file.name)), ...(json.buttons ?? []).map(button =>
        createElement("button", { key: button.label, disabled: commandDisabled || disabledCommands?.includes("*") ||
            disabledCommands?.includes(button.cmd), onClick: () => onCommand(button.cmd) }, button.label))),
}));

function streamResponse(message: Record<string, unknown>) {
    const payload = pack(message);
    const frame = new Uint8Array(4 + payload.length);
    new DataView(frame.buffer).setUint32(0, payload.length, false);
    frame.set(payload, 4);
    const read = vi.fn()
        .mockResolvedValueOnce({ done: false, value: frame })
        .mockResolvedValueOnce({ done: true });
    return { ok: true, body: { getReader: () => ({ read, cancel: async () => {} }) } };
}

describe("scope-owned command execution", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("delivers the actual same-scope stream and completion", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse({ title: "response" })));
        const onResponse = vi.fn();
        const onDone = vi.fn();
        runCommand({ command: "me", values: {}, onResponse, onDone });
        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(onResponse).toHaveBeenCalledWith({ title: "response" });
    });

    it("aborts an old stream and suppresses even a late response or completion", async () => {
        let resolveFetch!: (value: unknown) => void;
        const fetchMock = vi.fn().mockImplementation(() => new Promise(resolve => { resolveFetch = resolve; }));
        vi.stubGlobal("fetch", fetchMock);
        const onResponse = vi.fn();
        const onDone = vi.fn();
        runCommand({ command: "me", values: {}, onResponse, onDone });
        const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;

        const transition = beginScopeTransition();
        expect(signal.aborted).toBe(true);
        finishScopeTransition(transition);
        resolveFetch(streamResponse({ title: "old-scope result" }));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(onResponse).not.toHaveBeenCalled();
        expect(onDone).not.toHaveBeenCalled();
    });

    it("does not dispatch a stale command or a stale response action", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const generation = getScopeGeneration();
        const transition = beginScopeTransition();
        const onResponse = vi.fn();
        runCommand({ command: "me", values: {}, onResponse, onDone: vi.fn() });
        finishScopeTransition(transition);
        runCommand({ command: "me", values: {}, onResponse, onDone: vi.fn(), generation });
        render(createElement(RenderResponse, { jsonArr: [{ buttons: [{ label: "Confirm", cmd: "me" }] }], showDialog: vi.fn(), generation }));
        expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(onResponse).not.toHaveBeenCalled();
    });

    it("lets a retained same-scope runner start new work after the old request is fenced", async () => {
        let finishOld!: (value: unknown) => void;
        const fetchMock = vi.fn()
            .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
            .mockResolvedValueOnce(streamResponse({ content: "new result" }));
        vi.stubGlobal("fetch", fetchMock);
        const onComplete = vi.fn();
        const { result } = renderHook(() => useCommandExecution({ command: "me", values: {}, onComplete }));
        act(() => result.current.run());
        expect(result.current.isPending).toBe(true);
        act(() => {
            const transition = beginScopeTransition();
            finishScopeTransition(transition);
        });
        expect(result.current.isPending).toBe(false);
        await act(async () => {
            finishOld(streamResponse({ content: "stale result" }));
            result.current.run();
        });
        await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(onComplete.mock.calls[0][0].raw).toEqual({ content: "new result" });
    });

    it("requires a server-issued assignment review before force can dispatch", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const onResponse = vi.fn();
        runCommand({ command: "mail targets", values: { blitzSheet: "sheet:fixture", force: "True" }, onResponse, onDone: vi.fn() });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(onResponse.mock.calls[0][0].content).toContain("Review recipients");
    });

    it("refuses explicit API credentials rather than placing them in SSE URL or logs", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const onResponse = vi.fn();
        runCommand({ command: "example", values: { apiKey: "fixture-not-a-credential" }, onResponse, onDone: vi.fn() });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(onResponse.mock.calls[0][0].content).toContain("cannot safely");
        expect(JSON.stringify(onResponse.mock.calls)).not.toContain("fixture-not-a-credential");
    });
});

function framed(message: Record<string, unknown>) {
    const payload = pack(message);
    const frame = new Uint8Array(4 + payload.length);
    new DataView(frame.buffer).setUint32(0, payload.length, false);
    frame.set(payload, 4);
    return frame;
}
function framesResponse(...chunks: Uint8Array[]) {
    const read = vi.fn();
    for (const value of chunks) read.mockResolvedValueOnce({ done: false, value });
    read.mockResolvedValue({ done: true });
    return { ok: true, body: { getReader: () => ({ read, cancel: async () => {} }) } };
}
describe("whole command response", () => {
    afterEach(() => vi.unstubAllGlobals());
    it("retains an explicit denial despite later prose", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(framesResponse(
            framed({ content: "Working" }), framed({ success: false, content: "No permission" }),
            framed({ success: true, content: "Later output" })
        )));
        const onDone = vi.fn();
        runCommand({ command: "test", values: {}, onResponse: vi.fn(), onDone });
        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(onDone.mock.calls[0][0]).toMatchObject({ status: "error", messages: [{ content: "Working" }, { success: false }, { success: true }] });
    });
    it("keeps real confirmation despite a trailing success:true text frame", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(framesResponse(
            framed({ buttons: [{ label: "Confirm", cmd: '{"":"test","force":"true"}' }] }),
            framed({ success: true, content: "Review above" })
        )));
        const onDone = vi.fn();
        runCommand({ command: "test", values: {}, onResponse: vi.fn(), onDone });
        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(onDone.mock.calls[0][0].status).toBe("action");
    });
    it("does not mistake ordinary navigation actions for confirmation", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(framesResponse(framed({ content: "Response", buttons: [{ label: "Next", cmd: '~{"":"who","nationOrAlliances":"100"}' }] }))));
        const onDone = vi.fn();
        runCommand({ command: "test", values: {}, onResponse: vi.fn(), onDone });
        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(onDone.mock.calls[0][0].status).toBe("output");
    });
    it("does not mistake truncated or empty streams for settlement", async () => {
        const complete = framed({ content: "Working" });
        const partial = framed({ success: true, content: "done" }).slice(0, 7);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(framesResponse(complete, partial)).mockResolvedValueOnce(framesResponse()));
        for (const command of ["test1", "test2"]) {
            const onDone = vi.fn();
            runCommand({ command, values: {}, onResponse: vi.fn(), onDone });
            await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
            expect(onDone.mock.calls[0][0].status).toBe("unknown");
        }
    });
    it("fences synchronous repeat clicks and delivers one completion", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framesResponse(framed({ content: "Response" })));
        vi.stubGlobal("fetch", fetchMock);
        const onComplete = vi.fn();
        const { result } = renderHook(() => useCommandExecution({ command: "test", values: {}, onComplete }));
        act(() => { result.current.run(); result.current.run(); });
        await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(onComplete.mock.calls[0][0].status).toBe("output");
    });
});

describe("server-issued continuation", () => {
    afterEach(() => vi.unstubAllGlobals());
    it("does not run until chosen, fences duplicate confirmation and forwards full reviewed args", async () => {
        const command = JSON.stringify({ "": "deposits reset", nations: "100,200", ignoreGrants: "true", force: "true" });
        const fetchMock = vi.fn().mockResolvedValue(framesResponse(framed({ content: "Reset complete" })));
        vi.stubGlobal("fetch", fetchMock);
        const onComplete = vi.fn();
        render(createElement(RenderResponse, { jsonArr: [{ buttons: [{ label: "Confirm", cmd: command }, { label: "Cancel", cmd: " " }] }], showDialog: vi.fn(), onComplete }));
        expect(fetchMock).not.toHaveBeenCalled();
        const confirm = screen.getByRole("button", { name: "Confirm" });
        act(() => { fireEvent.click(confirm); fireEvent.click(confirm); });
        await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
        expect(fetchMock).toHaveBeenCalledOnce();
        const url = new URL(fetchMock.mock.calls[0][0]);
        expect(url.searchParams.get("nations")).toBe("100,200");
        expect(url.searchParams.get("force")).toBe("true");
        expect(url.searchParams.get("ignoreGrants")).toBe("true");
        expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
        expect(screen.getByText("Reset complete")).toBeTruthy();
    });
    it("does not dispatch a defender-filtered confirmation from the old mail command", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const onComplete = vi.fn();
        const cmd = JSON.stringify({ "": "mail targets", blitzSheet: "sheet:fixture", allowedEnemies: "nation:92003", force: "true" });
        render(createElement(RenderResponse, { jsonArr: [{ embeds: [{ description: "**subject:** `Targets`" }], buttons: [{ label: "Confirm", cmd }] }], showDialog: vi.fn(), onComplete }));
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.getByText(/This server cannot review defender-filtered delivery/)).toBeTruthy();
    });
    it("cancels a blank server action without dispatch", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(createElement(RenderResponse, { jsonArr: [{ buttons: [
            { label: "Confirm", cmd: '{"":"test","force":"true"}' }, { label: "Cancel", cmd: " " },
        ] }], showDialog: vi.fn() }));
        const cancel = screen.getByRole("button", { name: "Cancel" });
        const confirm = screen.getByRole("button", { name: "Confirm" });
        act(() => { fireEvent.click(cancel); fireEvent.click(confirm); });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    });
});

describe("bank subscription follow-on scope", () => {
    afterEach(() => vi.unstubAllGlobals());
    const frame = (subject: string) => ({ content: subject, buttons: [{
        label: "Unsubscribe", cmd: "=" + JSON.stringify({ "": "alerts bank unsubscribe", nation_or_alliances: subject }),
    }] });
    it("requires explicit all-subscriptions confirmation and retires every bank row, not other results", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framesResponse(framed({ content: "Unsubscribed from ALL bank alerts", success: true })));
        vi.stubGlobal("fetch", fetchMock);
        render(createElement(RenderResponse, { jsonArr: [frame("*"), frame("nation:123"), { content: "Other result" }], showDialog: vi.fn() }));
        fireEvent.click(screen.getByRole("button", { name: "Remove ALL bank alerts" }));
        expect(fetchMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(fetchMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Remove ALL bank alerts" }));
        fireEvent.click(screen.getByRole("button", { name: "Remove all alerts" }));
        await waitFor(() => expect(screen.getByText("Unsubscribed from ALL bank alerts")).toBeTruthy());
        expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("nation_or_alliances")).toBe("*");
        expect(screen.queryByText("nation:123")).toBeNull();
        expect(screen.getByText("Other result")).toBeTruthy();
    });
    it("removes only the matching subject and passes the returned explicit ID", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framesResponse(framed({ content: "Unsubscribed from 1 alerts", success: true })));
        vi.stubGlobal("fetch", fetchMock);
        render(createElement(RenderResponse, { jsonArr: [frame("nation:123"), frame("AA:123"), frame("*")], showDialog: vi.fn() }));
        fireEvent.click(screen.getAllByRole("button", { name: "Remove subject alerts" })[0]);
        await waitFor(() => expect(screen.getByText("Unsubscribed from 1 alerts")).toBeTruthy());
        expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("nation_or_alliances")).toBe("nation:123");
        expect(screen.queryByText("nation:123")).toBeNull();
        expect(screen.getByText("AA:123")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Remove ALL bank alerts" })).toBeTruthy();
    });
});

describe("review and follow-on results", () => {
    afterEach(() => vi.unstubAllGlobals());
    const preview = {
        embeds: [{ description: "Reset two balances. See attached file." }],
        files: [{ name: "transaction.txt" }],
        buttons: [{ label: "Confirm", cmd: '{"":"deposits reset","nations":"100,200","force":"true"}' },
            { label: "Cancel", cmd: " " }],
    };
    it("shows the richer review once and keeps it inspectable after completion", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framesResponse(framed({ success: true, content: "Balances updated" })));
        vi.stubGlobal("fetch", fetchMock);
        render(createElement(RenderResponse, { jsonArr: [{ content: "Please wait..." }, preview,
            { success: true, content: preview.embeds[0].description }], showDialog: vi.fn() }));
        expect(screen.getAllByText(preview.embeds[0].description)).toHaveLength(1);
        expect(screen.queryByText("Please wait...")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(screen.getByText("Balances updated")).toBeTruthy());
        expect(screen.getByText("Reviewed request")).toBeTruthy();
        expect(screen.getByText("transaction.txt")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    });
    it("retains the review, warns on truncation, and does not repeat an uncertain mutation", async () => {
        const fetchMock = vi.fn().mockResolvedValue(framesResponse(
            framed({ content: "Changed first balance" }), framed({ success: true, content: "Done" }).slice(0, 8)));
        vi.stubGlobal("fetch", fetchMock);
        const onComplete = vi.fn();
        render(createElement(RenderResponse, { jsonArr: [preview], showDialog: vi.fn(), onComplete }));
        const confirm = screen.getByRole("button", { name: "Confirm" });
        fireEvent.click(confirm);
        await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
        expect(screen.getByRole("alert").textContent).toMatch(/interrupted.*before retrying/i);
        expect(screen.getByText("Changed first balance")).toBeTruthy();
        expect(screen.getByText("transaction.txt")).toBeTruthy();
        fireEvent.click(confirm);
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(shouldReadback(onComplete.mock.calls[0][0])).toBe(true);
    });
    it("reads affected state after partial failure, not a single rejection or outstanding review", async () => {
        for (const [messages, expected] of [
            [[{ success: false, content: "Denied" }], false],
            [[{ content: "Updated first" }, { success: false, content: "Second failed" }], true],
            [[preview, { success: true, content: "Review" }], false],
            [[{ content: "Please wait..." }], true],
        ] as const) {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(framesResponse(...messages.map(message => framed(message as Record<string, unknown>)))));
            const onDone = vi.fn();
            runCommand({ command: "test", values: {}, onResponse: vi.fn(), onDone });
            await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
            expect(shouldReadback(onDone.mock.calls[0][0])).toBe(expected);
            if ("content" in messages[0] && messages[0].content === "Please wait...") expect(onDone.mock.calls[0][0].status).toBe("unknown");
        }
    });
});

it("refreshes a contextual caller after the server-issued follow-on, not its preview", async () => {
    const preview = { content: "Review balances", buttons: [{ label: "Confirm",
        cmd: '{"":"deposits reset","nations":"100","force":"true"}' }] };
    const fetchMock = vi.fn()
        .mockResolvedValueOnce(framesResponse(framed(preview)))
        .mockResolvedValueOnce(framesResponse(framed({ success: true, content: "Updated balance" })));
    vi.stubGlobal("fetch", fetchMock);
    try {
        showDialog.mockClear();
        const onReadback = vi.fn();
        const presentResult = vi.fn();
        render(createElement(CommandActionButton<["deposits", "reset"]>, {
            command: ["deposits", "reset"], args: { nations: "100" }, onReadback, presentResult,
        }));
        fireEvent.click(screen.getByRole("button", { name: "Run" }));
        await waitFor(() => expect(showDialog).toHaveBeenCalledOnce());
        expect(presentResult.mock.calls[0][0].status).toBe("action");
        expect(onReadback).not.toHaveBeenCalled();
        render(showDialog.mock.calls[0][1] as ReactElement);
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onReadback).toHaveBeenCalledOnce());
        expect(presentResult).toHaveBeenCalledTimes(2);
        expect(onReadback.mock.calls[0][0]).toMatchObject({ status: "success", message: "Updated balance" });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
});


it("presents a real review in its form and retires the old decision when the reviewed draft changes", async () => {
    showDialog.mockClear();
    const target = document.createElement("section");
    document.body.appendChild(target);
    const preview = (nation: string) => ({ content: "Review " + nation, buttons: [{ label: "Confirm",
        cmd: JSON.stringify({ "": "deposits reset", nations: nation, force: "true" }) }] });
    const fetchMock = vi.fn()
        .mockResolvedValueOnce(framesResponse(framed(preview("100"))))
        .mockResolvedValueOnce(framesResponse(framed(preview("200"))))
        .mockResolvedValueOnce(framesResponse(framed({ success: true, content: "Updated balance" })));
    vi.stubGlobal("fetch", fetchMock);
    const onReadback = vi.fn();
    const button = (nation: string) => createElement(CommandActionButton<["deposits", "reset"]>, {
        command: ["deposits", "reset"], args: { nations: nation }, inlineResultTarget: target, onReadback,
    });
    try {
        const { rerender } = render(button("100"));
        fireEvent.click(screen.getByRole("button", { name: "Run" }));
        await waitFor(() => expect(target.textContent).toContain("Review 100"));
        await waitFor(() => expect((screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement).disabled).toBe(false));
        expect(onReadback).not.toHaveBeenCalled();
        expect(showDialog).not.toHaveBeenCalled();
        rerender(button("200"));
        expect((screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement).disabled).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        expect(fetchMock).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: "Run again" }));
        await waitFor(() => expect(target.textContent).toContain("Review 200"));
        await waitFor(() => expect((screen.getByRole("button", { name: "Confirm" }) as HTMLButtonElement).disabled).toBe(false));
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        await waitFor(() => expect(onReadback).toHaveBeenCalledOnce());
        expect(target.textContent).toContain("Updated balance");
        expect(showDialog).not.toHaveBeenCalled();
        expect(new URL(fetchMock.mock.calls[2][0]).searchParams.get("nations")).toBe("200");
        rerender(button("300"));
        expect(target.textContent).toContain("Updated balance");
        expect(target.textContent).toContain("Previous inputs");
    } finally { vi.unstubAllGlobals(); target.remove(); }
});


it("cancels a local confirmation synchronously before an old Confirm click can run", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
        render(createElement(ConfirmCommandActionButton<["settings", "delete"]>, {
            command: ["settings", "delete"], args: { key: "fixture" }, label: "Clear",
        }));
        fireEvent.click(screen.getByRole("button", { name: "Clear" }));
        const cancel = screen.getByRole("button", { name: "Cancel" });
        const confirm = screen.getByRole("button", { name: "Confirm?" });
        act(() => { fireEvent.click(cancel); fireEvent.click(confirm); });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Clear" })).toBeTruthy();
    } finally { vi.unstubAllGlobals(); }
});

it("reviews account-wide privacy consequences before either explicit or default opt-out, and retires changed review", async () => {
    const fetchMock = vi.fn().mockResolvedValue(streamResponse({ success: true, content: "Set OPT_OUT to false" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
        const form = (optOut?: string) => createElement(CommandActionButton<["role", "optout"]>, {
            command: ["role", "optout"], args: optOut === undefined ? {} : { optOut },
            presentResult: vi.fn(),
        });
        const { rerender } = render(form());
        fireEvent.click(screen.getByRole("button", { name: "Review" }));
        expect(screen.getByRole("alert").textContent).toContain("all Discord servers");
        expect((screen.getByRole("button", { name: "Review" }) as HTMLButtonElement).disabled).toBe(true);
        expect(fetchMock).not.toHaveBeenCalled();
        rerender(form("false"));
        expect(screen.queryByRole("button", { name: "Opt out and delete records" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Review" }));
        expect(screen.getByRole("alert").textContent).toContain("cannot be restored");
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(fetchMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Review" }));
        fireEvent.click(screen.getByRole("button", { name: "Resume logging" }));
        await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
        expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("optOut")).toBe("false");
    } finally { vi.unstubAllGlobals(); }
});
