import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { balanceResourceKeys } from "@/pages/balance/withdrawal";
import { afterEach, describe, expect, it, vi } from "vitest";


import { planDiscordMessage, type Embed as EmbedSource } from "./markupRenderPlan";
import MarkupRenderer, { Embed, canRenderPlainText, hasDiscernableMarkup } from "./MarkupRenderer";

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("MarkupRenderer", () => {
    it("returns nothing for empty content", () => {
        const { container } = render(<MarkupRenderer content="" />);

        expect(container.innerHTML).toBe("");
        expect(canRenderPlainText("")).toBe(false);
    });

    it("classifies plain text, urls, and markdown consistently", () => {
        expect(canRenderPlainText("Just text")).toBe(true);
        expect(hasDiscernableMarkup("Just text")).toBe(false);

        expect(canRenderPlainText("https://example.com")).toBe(false);
        expect(hasDiscernableMarkup("**bold**")).toBe(true);
    });

    it("presents an incomplete bulk route total without claiming delivery or replacing the receipt", () => {
        const amount = "{ " + balanceResourceKeys.map(key => key === "MONEY" ? 1500 : 0).join(",") + " }";
        const file = `https://politicsandwar.com/nation/id=92001\tfalse\t${amount}\tSENT_TO_ALLIANCE_BANK\t"Route failed"`;
        const original = { id: "transfer-result", content: "Done!\nTotal sent: `{money=1500}` worth: ~$1,500", files: { "transfer-results.csv": file } };
        const plan = planDiscordMessage(original);
        expect(plan.content.kind).toBe("html");
        expect(plan.content.kind === "html" && plan.content.html).toContain("Total requested (processed transfers):");
        expect(original.content).toContain("Total sent:");
        expect(original.files["transfer-results.csv"]).toBe(file);
    });

    it("renders plain text without injecting html markup", () => {
        const { container } = render(<MarkupRenderer content="Simple value" />);

        expect(container.textContent).toBe("Simple value");
        expect(container.querySelector("span")).toBeNull();
    });

    it("renders markdown content as html", () => {
        render(<MarkupRenderer content="**bold** and _italic_" />);

        expect(screen.getByText("bold").tagName).toBe("STRONG");
        expect(screen.getByText("italic").tagName).toBe("EM");
    });

    it("renders command references as in-app links", () => {
        const { container } = render(<MarkupRenderer content="Try </settings info:1481873961384935498>" />);

        const anchor = container.querySelector("a.command-reference");
        expect(anchor).toBeTruthy();
        expect(anchor?.getAttribute("href")).toBe("#/command/settings%20info");
        expect(anchor?.textContent).toBe("/settings info");
    });

    it("renders plain mention tokens as stub spans", () => {
        const { container } = render(<MarkupRenderer content="<#1234> <@1234> <@&1234>" />);

        const mentions = Array.from(container.querySelectorAll("span.mention"));
        expect(mentions).toHaveLength(3);
        expect(mentions.map((mention) => mention.textContent)).toEqual(["<#1234>", "<@1234>", "<@&1234>"]);
    });

    it("can keep generated links out of the tab order for embedded arg descriptions", () => {
        const { container } = render(<MarkupRenderer content="https://example.com" disableLinkTabStops />);

        const anchor = container.querySelector("a");
        expect(anchor).toBeTruthy();
        expect(anchor?.getAttribute("tabindex")).toBe("-1");
    });

    it("resolves embed-aware mentions in message content and fields", () => {
        render(
            <Embed
                json={{
                    id: "embed-mentions",
                    content: "Hello <@123>",
                    users: { "123": "@Jesse" },
                    channels: { "456": "#general" },
                    embeds: [{
                        title: "Report for <@123>",
                        description: "See <#456>",
                        fields: [
                            { name: "Owner <@123>", value: "Channel <#456>", inline: true },
                        ],
                    }],
                }}
                
                showDialog={vi.fn() as never}
            />,
        );

        expect(screen.getAllByText("@Jesse").length).toBeGreaterThan(0);
        expect(screen.getAllByText("#general").length).toBeGreaterThan(0);
    });
});
describe("structured command result", () => {
    it("updates every relative timestamp and crosses from future to past; leaves code literal", () => {
        vi.useFakeTimers();
        const seconds = 1800000120;
        vi.setSystemTime((seconds - 120) * 1000);
        const literal = "<t:" + seconds + ":R>";
        const text = "**" + literal + "** / " + literal + " and `" + literal + "`";
        const { container, rerender, unmount } = render(<MarkupRenderer content={text} />);
        expect(screen.getAllByRole("button", { name: /in 2 minutes/ })).toHaveLength(2);
        expect(container.querySelector("iframe")).toBeNull();
        expect(container.querySelector("code")?.textContent).toBe(literal);

        act(() => vi.advanceTimersByTime(61000));
        expect(screen.getAllByRole("button", { name: /in 59 seconds/ })).toHaveLength(2);
        act(() => vi.advanceTimersByTime(60000));
        expect(screen.getAllByRole("button", { name: /1 second ago/ })).toHaveLength(2);

        rerender(<MarkupRenderer content={literal} disableLinkTabStops />);
        const trigger = screen.getByRole("button", { name: /1 second ago/ });
        expect(trigger.tabIndex).toBe(-1);
        unmount();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("uses the exact-time inspection and retains footer time without a footer label", async () => {
        const millis = 1800000000000;
        render(<Embed json={{ id: "timestamp-result", content: "<t:1800000000:F>", embeds: [
            { title: "Report", description: "", timestamp: new Date(millis).toISOString() },
        ] }} showDialog={vi.fn() as never} />);
        const triggers = screen.getAllByRole("button", { name: /inspect exact time/ });
        expect(triggers).toHaveLength(2);
        fireEvent.click(triggers[0]);
        expect(await screen.findByText("<t:1800000000:F>")).toBeTruthy();
        expect(screen.getByLabelText("Copy timestamp")).toBeTruthy();
    });

    it("preserves inline/full field ordering and actual server button argument", () => {
        const onCommand = vi.fn();
        const { container } = render(<Embed json={{ id: "fields", content: "", embeds: [{
            title: "Report", description: "", fields: [
                { name: "First", value: "100", inline: true },
                { name: "Wide", value: "Notes on scope", inline: false },
                { name: "", value: "", inline: true },
                { name: "Last", value: "200", inline: true },
            ],
        }], buttons: [{ label: "Confirm", cmd: "server command" }, { label: "Cancel", cmd: "" }] }}
            showDialog={vi.fn() as never} decision onCommand={onCommand} />);
        const fields = Array.from(container.querySelectorAll(".embedField"));
        expect(fields.map(field => field.querySelector(".embedFieldName")?.textContent)).toEqual(["First", "Wide", "Last"]);
        expect(fields.map(field => field.classList.contains("embedFieldInline"))).toEqual([true, false, true]);
        expect(fields.every(field => !field.hasAttribute("style"))).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
        expect(onCommand).toHaveBeenCalledWith("server command");
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCommand).toHaveBeenCalledWith("");
    });

    it("keeps equally long multiline comparison columns together", () => {
        const { container } = render(<Embed json={{ id: "price-fields", content: "", embeds: [{
            title: "Average", description: "", fields: [
                { name: "Resource", value: "food\ncoal", inline: true },
                { name: "Low", value: "100\n500", inline: true },
                { name: "High", value: "105\n510", inline: true },
                { name: "Notes", value: "Other details" },
            ],
        }] }} showDialog={vi.fn() as never} />);
        const columns = container.querySelector(".embedFieldColumns");
        expect(columns?.querySelectorAll(".embedField")).toHaveLength(3);
        expect(container.querySelector(".embedFieldGroupFull")?.textContent).toContain("Notes");
    });

    const tradeRows = ["credits", "food", "coal", "oil", "uranium", "lead", "iron", "bauxite", "gasoline", "munitions", "steel", "aluminum"];
    function tradeEmbed(average: boolean): EmbedSource {
        return {
            title: average ? "Global Trade Average 7d" : "Trade Price",
            description: "low: `{FOOD=112, COAL=2,694.50, OIL=.50}`\nhigh: `{FOOD=115, COAL=2,700, OIL=1}`\n",
            fields: [
                { name: "Resource", inline: true, value: tradeRows.map(key => average ? `[${key}](https://tinyurl.com/qmm5ue7?resource1=${key})` : key).join("\n") },
                { name: "Low", inline: true, value: ["0", "112", "2,694.50", ".50", ...Array(8).fill("0")].join("\n") },
                { name: "High", inline: true, value: ["0", "115", "2,700", "1", ...Array(8).fill("0")].join("\n") },
            ],
        };
    }

    it.each([true, false])("foregrounds matching trade price fields (average=%s) and keeps exact maps inspectable", average => {
        const embed = tradeEmbed(average);
        const { container } = render(<Embed json={{ id: "prices", content: "", embeds: [embed], buttons: [{ label: "Refresh", cmd: "refresh" }] }} showDialog={vi.fn() as never} />);
        expect(container.querySelector(".embedDescription")).toBeNull();
        expect(container.querySelector(".embedFieldColumns")?.querySelectorAll(".embedField")).toHaveLength(3);
        expect(screen.getByRole("button", { name: "Refresh" })).toBeDefined();
        if (average) expect(screen.getByRole("link", { name: "food" }).getAttribute("href")).toContain("resource1=food");
        const details = screen.getByText("Price maps").closest("details")!;
        expect(details.open).toBe(false);
        details.open = true;
        expect(details.textContent).toContain("{FOOD=112, COAL=2,694.50, OIL=.50}");
        expect(screen.getByRole("button", { name: "Copy low price map" })).toBeDefined();
    });

    it("does not hide trade output with unmatched values, rows, fields or conditions", () => {
        const changes: ((embed: EmbedSource) => void)[] = [
            e => { e.description += "Warning: unusual market activity"; },
            e => { e.description = e.description.replace("112", "113"); },
            e => { e.description = e.description.replace("FOOD=112", "FOOD=112, FOOD=112"); },
            e => { e.description = e.description.replace("FOOD=112", "FOOD=112, MONEY=1"); },
            e => { e.fields![1].value = e.fields![1].value.replace("112", ""); },
            e => { e.fields![0].value = e.fields![0].value.replace("food", "mystery"); },
            e => { e.fields!.push({ name: "Notes", value: "Other details" }); },
            e => { e.title = "Unknown prices"; },
        ];
        for (const change of changes) {
            const embed = tradeEmbed(false);
            change(embed);
            expect(planDiscordMessage({ id: "prices", content: "", embeds: [embed] }).embeds[0].duplicateTradeMaps).toBeUndefined();
        }
        const embed = tradeEmbed(true);
        embed.description += "Warning: unusual market activity";
        const { container } = render(<Embed json={{ id: "prices", content: "", embeds: [embed] }} showDialog={vi.fn() as never} />);
        expect(container.querySelector(".embedDescription")?.textContent).toContain("Warning: unusual market activity");
        expect(screen.queryByText("Price maps")).toBeNull();
    });

    it("keeps an image URL for unchanged bytes, revokes obsolete previews and releases downloads", () => {
        vi.useFakeTimers();
        const create = vi.fn().mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second").mockReturnValueOnce("blob:file");
        const revoke = vi.fn();
        vi.stubGlobal("URL", class extends URL {
            static createObjectURL = create;
            static revokeObjectURL = revoke;
        });
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
            expect(this.download).toBe("scope.txt");
            expect(this.href).toBe("blob:file");
        });
        const first = [1, 2];
        const json = (bytes: number[]) => ({ id: "attachments", content: "", images: { "map.png": bytes }, files: { "scope.txt": "exact scope" } });
        const showDialog = vi.fn() as never;
        const { rerender, unmount } = render(<Embed json={json(first)} showDialog={showDialog} />);
        expect(screen.getByRole("img", { name: "map.png" }).getAttribute("src")).toBe("blob:first");
        rerender(<Embed json={json(first)} showDialog={showDialog} />);
        expect(create).toHaveBeenCalledTimes(1);
        rerender(<Embed json={json([3, 4])} showDialog={showDialog} />);
        expect(revoke).toHaveBeenCalledWith("blob:first");
        expect(screen.getByRole("img", { name: "map.png" }).getAttribute("src")).toBe("blob:second");
        fireEvent.click(screen.getByRole("button", { name: "Download scope.txt" }));
        expect(click).toHaveBeenCalledTimes(1);
        expect(revoke).not.toHaveBeenCalledWith("blob:file");
        act(() => vi.advanceTimersByTime(1000));
        expect(revoke).toHaveBeenCalledWith("blob:file");
        unmount();
        expect(revoke).toHaveBeenCalledWith("blob:second");
    });
});
