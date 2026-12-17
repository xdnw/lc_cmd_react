import { formatDiscordTimestamp } from "./discordTimestamp";
import { describe, expect, it } from "vitest";

import { canUseFastMarkupPath, createOptions, markup, markupWithPreparedOptions } from "./discord";

describe("markup", () => {
    it("detects fast-path eligibility for representative inputs", () => {
        expect(canUseFastMarkupPath("Plain text only", false)).toBe(true);
        expect(canUseFastMarkupPath("Plain text https://example.com", false)).toBe(true);
        expect(canUseFastMarkupPath("**bold** and _italic_", false)).toBe(false);
        expect(canUseFastMarkupPath("Hello <@123>", false)).toBe(false);
        expect(canUseFastMarkupPath("> quote", false)).toBe(false);
        expect(canUseFastMarkupPath("emoji :wave:", true)).toBe(false);
        expect(canUseFastMarkupPath("emoji :wave:", false)).toBe(true);
        expect(canUseFastMarkupPath("[docs](https://example.com)", false)).toBe(false);
    });

    it("uses the fast path for plain text while preserving links and line breaks", () => {
        const html = markup({
            txt: "Plain text https://example.com\nSecond line",
            replaceEmoji: false,
        });

        expect(html).toContain('<a href="https://example.com"');
        expect(html).toContain("<br/>");
        expect(html).toContain("Plain text ");
        expect(html).toContain("Second line");
    });

    it("still runs the rich parser for markdown formatting", () => {
        const html = markup({
            txt: "**bold** and _italic_",
            replaceEmoji: false,
        });

        expect(html).toContain("<strong>bold</strong>");
        expect(html).toContain("<em>italic</em>");
    });

    it("renders masked HTTP links without leaking angle delimiters or injecting markup", () => {
        const html = markup({ txt: "[Alder & Reach](<https://politicsandwar.com/nation/id=92010>) [docs](https://example.com) [<img>](https://example.com) [bad](javascript:alert(1))", replaceEmoji: false });
        expect(html).toContain('href="https://politicsandwar.com/nation/id=92010"');
        expect(html).toContain('>Alder &amp; Reach</a>');
        expect(html).toContain('>docs</a>');
        expect(html).toContain('&lt;img&gt;</a>');
        expect(html).not.toContain('href="javascript:');
        expect(html).not.toContain('[Alder');
    });

    it("renders slash command references as in-app command links", () => {
        const html = markup({
            txt: "Run </settings info:1481873961384935498>",
            replaceEmoji: false,
        });

        expect(html).toContain('class="command-reference"');
        expect(html).toContain('href="#/command/settings%20info"');
        expect(html).toContain('>/settings info</a>');
    });

    it("renders plain mention tokens as stub spans without embed metadata", () => {
        const html = markup({
            txt: "Hello <@123> in <#456> with <@&789>",
            replaceEmoji: false,
        });

        expect(html).toContain('class="mention user"');
        expect(html).toContain('&lt;@123&gt;');
        expect(html).toContain('class="mention channel"');
        expect(html).toContain('&lt;#456&gt;');
        expect(html).toContain('class="mention role"');
        expect(html).toContain('&lt;@&amp;789&gt;');
    });

    it("reuses prepared embed options without changing mention rendering", () => {
        const embed = {
            id: "prepared-options",
            content: "",
            users: { "123": "@Jesse" },
            channels: { "456": "#general" },
        };

        const prepared = markupWithPreparedOptions({
            txt: "Hello <@123> in <#456>",
            replaceEmoji: true,
            options: createOptions({ embed }),
        });

        const direct = markup({
            txt: "Hello <@123> in <#456>",
            replaceEmoji: true,
            embed,
        });

        expect(prepared).toContain('@Jesse');
        expect(prepared).toContain('#general');
        expect(prepared).toBe(direct);
    });
});
describe("Discord timestamp format", () => {
    it("uses seconds on the wire, supports all declared styles, and preserves malformed literals", () => {
        const html = markup({ txt: "<t:1800000000> <t:1800000000:s> <t:1800000000:S> <t:1800000000:z> <t:999999999999999999:R> `<t:1800000000:R>`", replaceEmoji: false });
        expect(html.match(/data-discord-timestamp=/g)).toHaveLength(3);
        expect(html).toContain('datetime="2027-01-15T08:00:00.000Z"');
        expect(html).toContain("&lt;t:1800000000:z&gt;");
        expect(html).toContain("<code>&lt;t:1800000000:R&gt;</code>");
        expect(html).not.toContain("iframe");
        expect(html).not.toContain("epochconverter");
    });

    it("formats signed relative durations at changing scales", () => {
        const now = 1800000000000;
        expect(formatDiscordTimestamp(now + 3600000, "R", now)).toBe("in 1 hour");
        expect(formatDiscordTimestamp(now - 3600000, "R", now)).toBe("1 hour ago");
        expect(formatDiscordTimestamp(now + 30 * 86400000, "R", now)).toBe("in 1 month");
        expect(formatDiscordTimestamp(now, "R", now)).toBe("just now");
        expect(formatDiscordTimestamp(now + 59000, "R", now)).toBe("in 59 seconds");
    });
});
