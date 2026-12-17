import { fireEvent, render, screen } from "@testing-library/react";
import { createRef, useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { AnchoredInspection } from "./anchored-inspection";
import LazyTooltip from "./LazyTooltip";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

describe("shared tooltip and inspection", () => {
    it("uses the real asChild trigger and preserves caller props, ref and click", async () => {
        const ref = createRef<HTMLElement>();
        const click = vi.fn();
        const { container } = render(
            <Tooltip>
                <TooltipTrigger asChild ref={ref} className="my-trigger">
                    <button type="button" onClick={click}>Copy</button>
                </TooltipTrigger>
                <TooltipContent>Copy exact value</TooltipContent>
            </Tooltip>,
        );
        const button = screen.getByRole("button", { name: "Copy" });
        expect(ref.current).toBe(button);
        expect(container.firstElementChild).toBe(button);
        expect(button.classList.contains("my-trigger")).toBe(true);
        fireEvent.focus(button);
        expect(await screen.findByRole("tooltip")).toHaveProperty("textContent", "Copy exact value");
        expect(button.getAttribute("aria-describedby")).toBeTruthy();
        fireEvent.click(button);
        expect(click).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("routes the simple lazy hint through the same focusable tooltip", async () => {
        render(<LazyTooltip content="Short help">Value</LazyTooltip>);
        const trigger = screen.getByText("Value");
        expect(trigger.tabIndex).toBe(0);
        fireEvent.focus(trigger);
        expect(await screen.findByRole("tooltip")).toHaveProperty("textContent", "Short help");
        fireEvent.blur(trigger);
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("mounts details deliberately, preserves the current subject, and closes on replacement", async () => {
        const mounted = vi.fn();
        const rowClick = vi.fn();
        const action = vi.fn();
        function Details({ subject }: { subject: number }) {
            useEffect(() => { mounted(subject); }, [subject]);
            return <button type="button" onClick={action}>Action for {subject}</button>;
        }
        const tree = (subject: number, label: string) => (
            <div onClick={rowClick}>
                <AnchoredInspection subjectKey={subject} label="Value" trigger={<button type="button">{label}</button>}>
                    <Details subject={subject} />
                </AnchoredInspection>
            </div>
        );
        const { rerender } = render(tree(17, "Inspect A"));
        expect(mounted).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "Inspect A" }));
        // JSDOM has no anchor geometry; Popper may mark the contents hidden.
        // The browser walk owns placement; here check actual mount/identity.
        expect(await screen.findByRole("dialog", { hidden: true })).toBeTruthy();
        expect(mounted).toHaveBeenCalledWith(17);
        rerender(tree(17, "Inspect A updated"));
        fireEvent.click(screen.getByText("Action for 17", { exact: true }));
        expect(action).toHaveBeenCalledTimes(1);
        expect(rowClick).not.toHaveBeenCalled();

        rerender(tree(29, "Inspect B"));
        expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
        expect(mounted).not.toHaveBeenCalledWith(29);
        fireEvent.click(screen.getByRole("button", { name: "Inspect B" }));
        expect(await screen.findByText("Action for 29", { exact: true })).toBeTruthy();
        expect(mounted).toHaveBeenCalledWith(29);
        expect(screen.queryByText("Action for 17", { exact: true })).toBeNull();
    });
});
