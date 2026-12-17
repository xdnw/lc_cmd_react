import { useCallback } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TABLE } from "@/lib/endpoints";
import type { WebTable } from "@/lib/apitypes";
import SettingEditDialog from "./components/SettingEditDialog";
import { GUILD_SETTING_COLUMNS, GUILD_SETTING_TABLE_TYPE, normalizeGuildSettingRows } from "./settingsDomain";

vi.mock("@/components/api/SessionContext", () => ({
    useSession: () => ({ session: { guild: "lab" }, refetchSession: vi.fn() }),
}));
vi.mock("./defenseChannelChoices", () => ({
    channelMention: (value: string) => value,
    useDefenseChannelChoices: () => ({ query: {}, channels: [], options: [] }),
}));
vi.mock("./allianceRegistration", () => ({
    allianceIds: (value: string) => value,
    validAllianceIds: () => true,
    useRegistrationNames: () => new Map(),
}));
vi.mock("@/components/cmd/CommandActionButton", () => ({
    default: ({ command, args, label, disabled, onReadback }: {
        command: string[]; args: Record<string, string>; label: string; disabled: boolean; onReadback: () => void;
    }) => {
        const submit = useCallback(() => { sent(command, args); onReadback(); }, [command, args, onReadback]);
        return <button disabled={disabled} onClick={submit}>{label}</button>;
    },
}));
const sent = vi.hoisted(() => vi.fn());

function table(flag: string | null, contentAllowed = flag !== null): WebTable {
    return { cells: [[], ["MAIL_NEW_APPLICANTS", "boolean", "RECRUIT", "ALLIANCE_APPLICATION", "Applicant mail", flag, flag, false, false, true, null, flag],
        ["MAIL_NEW_APPLICANTS_SUBJECT", "String", "RECRUIT", "ALLIANCE_APPLICATION", "Subject", "Welcome {leader}", "Welcome {leader}", false, false, contentAllowed, null, "Welcome {leader}"],
        ["MAIL_NEW_APPLICANTS_TEXT", "String", "RECRUIT", "ALLIANCE_APPLICATION", "Message", "Join our Discord", "Join our Discord", false, false, contentAllowed, null, "Join our Discord"]] };
}

function renderActivation(before: string | null, after: string, contentAllowed = before !== null) {
    sent.mockClear();
    const client = new QueryClient();
    const rows = normalizeGuildSettingRows(table(before, contentAllowed)).rows;
    const refresh = vi.fn(async () => {
        client.setQueryData([TABLE.endpoint.name, { type: GUILD_SETTING_TABLE_TYPE, selection_str: "*", columns: GUILD_SETTING_COLUMNS }], { data: table(after) });
        return null;
    });
    render(<QueryClientProvider client={client}><SettingEditDialog row={rows[0]} applicantSettings={rows} onRefreshSetting={refresh} /></QueryClientProvider>);
    return refresh;
}

describe("applicant setting action through the existing command form", () => {
    it.each<[string | null, string, string, string]>([
        [null, "false", "Save disabled", "Disabled"],
        ["false", "true", "Enable applicant mail", "Enabled"],
        ["true", "false", "Disable applicant mail", "Disabled"],
    ])("writes the reviewed %s state as %s and waits for readback", async (before, after, label, status) => {
        const refresh = renderActivation(before, after);
        const action = screen.getByRole("button", { name: label });
        expect(sent).not.toHaveBeenCalled();
        if (before === "false") {
            expect(screen.getByText("Welcome {leader}")).toBeTruthy();
            expect(screen.getByText("Join our Discord")).toBeTruthy();
        }
        fireEvent.click(action);
        expect(sent).toHaveBeenCalledExactlyOnceWith(["settings", "info"], { key: "MAIL_NEW_APPLICANTS", value: after });
        expect(refresh).toHaveBeenCalledExactlyOnceWith("MAIL_NEW_APPLICANTS");
        await waitFor(() => expect(screen.getByText(status, { exact: true })).toBeTruthy());
        expect((action as HTMLButtonElement).disabled).toBe(true);
    });
    it("does not offer activation if subject/body dependencies cannot be read", () => {
        renderActivation("false", "true", false);
        expect((screen.getByRole("button", { name: "Enable applicant mail" }) as HTMLButtonElement).disabled).toBe(true);
        expect(sent).not.toHaveBeenCalled();
    });
});
