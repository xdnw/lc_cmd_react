import React from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PageHeaderProvider, useActivePageHeader } from "@/components/layout/PageHeaderContext";
import { LIST_COALITIONS } from "@/lib/endpoints";
import CoalitionsPage, { ContextualCoalitions } from "./index";
import { CoalitionSubjectAdd } from "./CoalitionPolicyContext";
import { getScopeGeneration } from "@/lib/sessionScope";

const { read, showDialog, permitted, scope, form } = vi.hoisted(() => ({
  read: vi.fn(), showDialog: vi.fn(), permitted: vi.fn(), scope: { version: 1 }, form: vi.fn(() => null),
}));
vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({ session: { guild: "42", guild_name: "Home", fa_server: "43", fa_server_name: "FA Hub" }, scopeVersion: scope.version }),
}));
vi.mock("@/utils/PermUtil", () => ({ usePermission: () => ({ permission: { success: permitted() } }) }));
vi.mock("@/components/layout/DialogContext", () => ({ useDialog: () => ({ showDialog }) }));
vi.mock("@/components/cmd/CommandDialogForm", () => ({ default: form }));
vi.mock("../login_picker", () => ({ default: () => null }));
vi.mock("@/lib/queries", async importOriginal => ({
  ...await importOriginal<object>(),
  bulkQueryOptions: (endpoint: { name: string }) => ({ queryKey: [endpoint.name], queryFn: read }),
}));

function Header() {
  const header = useActivePageHeader();
  return <header>{header?.title}{header?.actions}</header>;
}

afterEach(() => { cleanup(); vi.clearAllMocks(); scope.version = 1; });

function mount(canExport = true) {
  permitted.mockReturnValue(canExport);
  read.mockResolvedValue({ data: { coalitions: [
    { name: "Border Watch", members: [{ id: 77, name: "Rose", deleted: false }] },
    { name: "Trade Partners", members: [{ id: 88, name: "Copper Coast", deleted: false }] },
  ] } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><PageHeaderProvider>
    <Header /><CoalitionsPage />
  </PageHeaderProvider></MemoryRouter></QueryClientProvider>);
  return client;
}

describe("coalition tools through the shared menu", () => {
  it("does not dispatch navigation, opens actual shown copy, launches sheet command and refreshes the read", async () => {
    const user = userEvent.setup();
    const client = mount();
    await screen.findByRole("region", { name: "Members of Border Watch" });
    const trigger = screen.getByRole("button", { name: "Coalition tools" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    const generate = await screen.findByRole("menuitem", { name: "Generate coalition…" });
    await waitFor(() => expect(document.activeElement).toBe(generate));
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Copy shown groups…" }));
    expect(showDialog).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    const preview = within(dialog).getByRole("textbox", { name: "Coalition copy preview" }) as HTMLTextAreaElement;
    expect(preview.value).toContain("AA:77");
    expect(preview.value).toContain("AA:88");
    expect(within(dialog).getByRole("radio", { name: /Shown/ }).getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Export sheet…" }));
    expect(showDialog).toHaveBeenCalledTimes(1);
    expect(showDialog.mock.calls[0][0]).toBe("Coalition sheet");
    expect(showDialog.mock.calls[0][1].props.children.props.commandPath).toEqual(["coalition", "sheet"]);
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Refresh" }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(client.getQueryData([LIST_COALITIONS.endpoint.name])).toBeTruthy();
    expect(screen.getByRole("region", { name: "Members of Border Watch" })).toBeTruthy();
  });

  it("keeps permission-disabled command entries non-actionable", async () => {
    const user = userEvent.setup();
    mount(false);
    await screen.findByRole("region", { name: "Members of Border Watch" });
    const trigger = screen.getByRole("button", { name: "Coalition tools" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    const sheet = await screen.findByRole("menuitem", { name: "Export sheet…" });
    expect(sheet.getAttribute("aria-disabled")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Copy shown groups…" })));
    await user.keyboard("{Escape}");
    expect(showDialog).not.toHaveBeenCalled();
  });
});

describe("contextual alliance policy", () => {
  const subject = { id: 77, name: "Rose" };
  function mountContext(canEdit: boolean) {
    permitted.mockReturnValue(canEdit);
    read.mockResolvedValue({ data: { coalitions: [
      { name: "DNR", members: [{ id: 77, name: "Rose", deleted: false }] },
      { name: "FA_FIRST", members: [{ id: 77, name: "Rose", deleted: false }] },
      { name: "IGNORE_FA", members: [{ id: 770, name: "Rose", deleted: false }] },
      { name: "COUNTER", members: [{ id: "9007199254741069", name: "Rose", deleted: false }] },
    ] } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = () => <QueryClientProvider client={client}><MemoryRouter><PageHeaderProvider>
      <Header /><ContextualCoalitions subject={subject} scopeVersion={1} generation={getScopeGeneration()} />
    </PageHeaderProvider></MemoryRouter></QueryClientProvider>;
    return { ...render(view()), view };
  }

  it("finds only exact alliance entries, preserves delegated scope, shows full group through the existing editor and opens bound review", async () => {
    const user = userEvent.setup();
    mountContext(true);
    const region = await screen.findByRole("region", { name: "Coalition memberships of Rose" });
    expect(within(region).getByText("Home · FA: FA Hub")).toBeTruthy();
    expect(within(region).getByRole("button", { name: /^DNR/ })).toBeTruthy();
    expect(within(region).getByRole("button", { name: /^FA_FIRST/ })).toBeTruthy();
    expect(within(region).queryByRole("button", { name: /^IGNORE_FA/ })).toBeNull();
    expect(within(region).queryByRole("button", { name: /^COUNTER/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Coalitions" })).toBeNull();
    await user.click(within(region).getByRole("button", { name: /^FA_FIRST/ }));
    expect(await screen.findByRole("region", { name: "Members of FA_FIRST" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Rose memberships/ }));
    await user.click(within(screen.getByRole("region", { name: "Coalition memberships of Rose" })).getByRole("button", { name: "Add to coalition" }));
    expect(showDialog.mock.calls[0][0]).toBe("Add Rose to coalition");
    const child = showDialog.mock.calls[0][1];
    expect(child.type).toBe(CoalitionSubjectAdd);
    expect(child.props.subject).toEqual(subject);
    expect(child.props.scopeVersion).toBe(1);
    render(child);
    const calls = form.mock.calls as unknown as Array<[Record<string, unknown>]>;
    const props = calls[calls.length - 1]?.[0];
    expect(props?.initialValues).toEqual({ alliances: "AA:77" });
    expect(props?.confirmLabel).toBe("Confirm add");
    const draftError = props?.draftError as (value: Record<string,string>) => string | undefined;
    expect(draftError({ alliances: "AA:77" })).toBeUndefined();
    expect(draftError({ alliances: "AA:770" })).toBeTruthy();
  });

  it("does not offer mutations without command access and drops stale scoped context", async () => {
    const mounted = mountContext(false);
    const region = await screen.findByRole("region", { name: "Coalition memberships of Rose" });
    expect(within(region).queryByRole("button", { name: "Add to coalition" })).toBeNull();
    expect(within(region).queryByRole("button", { name: "Remove" })).toBeNull();
    scope.version = 2;
    mounted.rerender(mounted.view());
    expect(screen.getByRole("alert").textContent).toContain("Server changed");
    expect(screen.queryByRole("region", { name: "Coalition memberships of Rose" })).toBeNull();
  });
});
