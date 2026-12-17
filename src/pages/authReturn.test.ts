import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSession } from "@/lib/apitypes";
import { clearPendingAuthReturn, consumeAuthReturn, getEntryDestination, getPostAuthDestination, rememberAuthReturn, resumeAuthReturn } from "./authReturn";

const base = { expires: 1, delegates_to: 0, fa_server: 0, ma_server: 0 };
function session(fields: Partial<WebSession> = {}): WebSession { return { ...base, ...fields }; }

describe("identity-dependent activity entry", () => {
    beforeEach(() => { clearPendingAuthReturn(); vi.restoreAllMocks(); });
    it("uses the existing login and guild return entry and never nests callback routes", () => {
        expect(getEntryDestination("/guild_select", "?returnTo=%2Fbalance%3Fprivate%3D1")).toBe("/balance");
        expect(getEntryDestination("/login", "?returnTo=%2Flogin%2Fsecret")).toBeNull();
        expect(getEntryDestination("/announcements", "?scope=private")).toBe("/announcements");
    });
    it("requires only an applicable identity at the activity", () => {
        expect(getPostAuthDestination("/balance", session({user:"42"}))).toBe("/register?returnTo=%2Fbalance");
        expect(getPostAuthDestination("/balance", session({nation:123, nation_valid:false}))).toBe("/register?returnTo=%2Fbalance");
        expect(getPostAuthDestination("/balance", session({nation:123}))).toBe("/guild_select?returnTo=%2Fbalance");
        expect(getPostAuthDestination("/balance", session({nation:123, guild:"77"}))).toBe("/balance");
        expect(getPostAuthDestination("/settings", session({user:"42"}))).toBe("/guild_select?returnTo=%2Fsettings");
        expect(getPostAuthDestination("/temporary-conflicts", session({user:"42"}))).toBe("/register?returnTo=%2Ftemporary-conflicts");
        expect(getPostAuthDestination("/temporary-conflicts", session({nation:123}))).toBe("/temporary-conflicts");
        expect(getPostAuthDestination("/multi_v2/123", session({user:"42"}))).toBe("/multi_v2/123");
        const mismatched = session({user:"42", nation:123, guild:"77", registered:true, registered_nation:456});
        expect(getPostAuthDestination("/raid", mismatched)).toBe("/raid");
        expect(getPostAuthDestination("/balance", mismatched)).toBe("/register?returnTo=%2Fbalance");
    });
    it("never carries a guild return across a different account or selected guild", () => {
        rememberAuthReturn("token", "/announcement/123?secret=fixture", session({user:"42", nation:123, guild:"77"}));
        const {intent} = consumeAuthReturn("token");
        expect(resumeAuthReturn(intent, session({user:"42", nation:123, guild:"77"}))).toBe("/announcements");
        expect(resumeAuthReturn(intent, session({user:"42", nation:123, guild:"88"}))).toBe("/home");
        expect(resumeAuthReturn(intent, session({user:"42", nation:123}))).toBe("/home");
        expect(resumeAuthReturn(intent, session({user:"43", nation:123, guild:"77"}))).toBe("/home");
        expect(resumeAuthReturn(intent, session({user:"42", nation:999, guild:"77"}))).toBe("/home");
    });
    it("consumes intent once; uncorrelated token links are valid but do not restore a target", () => {
        rememberAuthReturn("token", "/records?private=secret", null);
        const first = consumeAuthReturn("token");
        expect(first.valid).toBe(true);
        expect(first.intent?.destination).toBe("/records");
        expect(consumeAuthReturn("token")).toEqual({valid:true, intent:null});
    });
    it("requires a matching fresh OAuth state and does not confuse methods", () => {
        rememberAuthReturn("discord", "/raid", null, "state-one");
        expect(consumeAuthReturn("discord", "state-two")).toEqual({valid:false, intent:null});
        expect(consumeAuthReturn("discord", "state-one")).toEqual({valid:false, intent:null});
        rememberAuthReturn("discord", "/raid", null, "state-two");
        expect(consumeAuthReturn("token")).toEqual({valid:true, intent:null});
        rememberAuthReturn("discord", "/raid", null, "state-three");
        expect(consumeAuthReturn("discord", "state-three").intent?.destination).toBe("/raid");
    });
    it("ignores expired tab-local context", () => {
        const now = vi.spyOn(Date, "now").mockReturnValue(1000);
        rememberAuthReturn("token", "/balance", null);
        now.mockReturnValue(1000 + 31 * 60 * 1000);
        expect(consumeAuthReturn("token")).toEqual({valid:true, intent:null});
    });
    it("returns to account management after deliberate linking without a tool intent", () => {
        rememberAuthReturn("discord", null, session({nation:123}), "state-one", true);
        const {intent} = consumeAuthReturn("discord", "state-one");
        expect(resumeAuthReturn(intent, session({nation:123,user:"42",registered:true,registered_nation:123}))).toBe("/register");
    });
});
