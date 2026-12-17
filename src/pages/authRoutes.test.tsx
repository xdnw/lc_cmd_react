import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LoginComponent } from "@/pages/login";
import { LogoutComponent } from "@/pages/logout";
import { OAuth2Component } from "@/pages/oauth2";
import GuildPicker from "@/pages/guild_picker";
import Unregister from "@/pages/unregister";
import { clearPendingAuthReturn, rememberAuthReturn } from "@/pages/authReturn";
import type { WebSession } from "@/lib/apitypes";

const { transitionSessionMock, sessionRef, optionsRef } = vi.hoisted(() => ({
  transitionSessionMock: vi.fn(),
  optionsRef: { guilds: ["77", "88"], nations: [123, 456] },
  sessionRef: { current: { guild: "77", guild_name: "First guild", user: "42", nation: 123, registered: false } as Record<string, unknown> | null },
}));

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    session: sessionRef.current,
    isLoading: false,
    error: null,
    transitionSession: transitionSessionMock,
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: [string, { type: string }] }) => ({
    data: { data: queryKey[1].type === "SessionGuild"
      ? { size: optionsRef.guilds.length, key_string: optionsRef.guilds, text: optionsRef.guilds.map(id => id === "77" ? "First guild" : "Other guild") }
      : { size: optionsRef.nations.length, key_numeric: optionsRef.nations, text: optionsRef.nations.map(id => id === 123 ? "Example" : "Another nation") } },
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));

vi.mock("@/components/cmd/QueryComponent", () => ({
  default: ({ argName, setOutputValue }: { argName: string; setOutputValue: (name: string, value: string) => void }) => (
    <button onClick={() => setOutputValue(argName, argName === "guild" ? "88" : "123")}>
      {argName === "guild" ? "Choose other guild" : "Choose nation"}
    </button>
  ),
}));

type Transition = {
  complete: () => void;
  fail: (message?: string) => void;
};
let transition: Transition | undefined;

function Destination() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <div data-testid="route">{location.pathname}{location.search}</div>
    <div data-testid="notice">{location.state?.authNotice}</div>
    <div data-testid="registration-candidate">{location.state?.registrationNation}</div>
    <button onClick={() => { void navigate(-1); }}>Back</button>
  </>;
}

function ScopeRemountHarness() {
  const [scope, setScope] = useState(0);
  return <>
    <button onClick={() => setScope(value => value + 1)}>Verify changed session</button>
    <Routes key={scope}>
          <Route path="/login/:token" element={<LoginComponent />} />
          <Route path="/oauth2" element={<OAuth2Component />} />
          <Route path="/logout" element={<LogoutComponent />} />
          <Route path="/guild_select" element={<GuildPicker />} />
          <Route path="/unregister" element={<Unregister />} />
          <Route path="*" element={<Destination />} />
    </Routes>
  </>;
}

function renderRoute(initial: string | { pathname: string; search?: string; state?: object }) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={["/previous", initial]} initialIndex={1}>
        <ScopeRemountHarness />
      </MemoryRouter>
    </StrictMode>,
  );
}

describe("session transition entry", () => {
  beforeEach(() => {
    sessionRef.current = { guild: "77", guild_name: "First guild", user: "42", nation: 123, registered: false };
    optionsRef.guilds = ["77", "88"];
    optionsRef.nations = [123, 456];
    transition = undefined;
    clearPendingAuthReturn();
    transitionSessionMock.mockReset();
    transitionSessionMock.mockImplementation((endpoint, _args, options) => {
      if (endpoint === "unset_guild") {
        if (sessionRef.current) sessionRef.current = { ...sessionRef.current, guild: undefined };
        return Promise.resolve(sessionRef.current);
      }
      return new Promise((resolve, reject) => {
      transition = {
        complete: () => { options?.beforeResume?.(); resolve(sessionRef.current); },
        fail: (message) => reject(new Error(message ?? "Transition failed")),
      };
      });
    });
    window.history.replaceState({}, "", "/");
  });

  it("consumes a token URL once under StrictMode and replaces the callback before the response", async () => {
    renderRoute("/login/fixture-token?guild=77");

    await waitFor(() => expect(screen.getByTestId("route").textContent).toContain("/login"));
    expect(screen.getByTestId("route").textContent).not.toContain("fixture-token");
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
    expect(transitionSessionMock).toHaveBeenCalledWith(
      "set_token", { token: "fixture-token", guild_id: "77" },
    );

    act(() => transition?.complete());
    await waitFor(() => expect(screen.getByTestId("route").textContent).toContain("/home"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("route").textContent).toContain("/previous");
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
  });

  it("removes outer OAuth credentials and does not retry a failed callback from history", async () => {
    rememberAuthReturn("discord", "/raid", null, "fixture-state");
    window.history.replaceState({}, "", "/?code=fixture-code&state=fixture-state#/oauth2");
    renderRoute("/oauth2");

    await waitFor(() => expect(screen.getByTestId("route").textContent).toContain("/login"));
    expect(window.location.search).toBe("");
    expect(transitionSessionMock).toHaveBeenCalledWith(
      "set_oauth_code", { code: "fixture-code" },
    );
    await act(async () => transition?.fail());
    expect(screen.getByTestId("notice").textContent).toContain("login-failed");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("route").textContent).toContain("/previous");
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
  });

  it("uses the authoritative logout transition, preserving unrelated preferences and replacing its entry", async () => {
    window.localStorage.setItem("test-independent-preference", "dark");
    renderRoute("/logout");
    expect(transitionSessionMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(screen.getByTestId("route").textContent).toContain("/home"));
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
    expect(transitionSessionMock).toHaveBeenCalledWith("logout", {});
    sessionRef.current = null;
    await act(async () => transition?.complete());
    expect(transitionSessionMock).toHaveBeenLastCalledWith("logout", {});
    expect(window.localStorage.getItem("test-independent-preference")).toBe("dark");
    window.localStorage.removeItem("test-independent-preference");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("route").textContent).toContain("/previous");
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
  });

  it("shows an unconfirmed logout on the logout page and permits an explicit retry", async () => {
    renderRoute("/logout");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(screen.getByTestId("route").textContent).toBe("/home"));
    await act(async () => transition?.fail());
    expect(screen.getByRole("heading", { name: "Sign out of Locutus?" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Sign-out could not be confirmed");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(transitionSessionMock).toHaveBeenCalledTimes(2);
    expect(transitionSessionMock).toHaveBeenLastCalledWith("logout", {});
  });

  it("submits a guild choice deliberately and does not reopen a previous guild's return URL", async () => {
    renderRoute("/guild_select?returnTo=%2Fbalance%3FprivateDraft%3D1");
    expect((screen.getByRole("radio", { name: /First guild/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Other guild" }));
    const submit = screen.getByRole("button", { name: "Switch server" });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    expect(transitionSessionMock).not.toHaveBeenCalled();
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
    expect(transitionSessionMock).toHaveBeenCalledWith("set_guild", { guild: "88" });
    sessionRef.current = { ...sessionRef.current, guild: "88" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/home");
  });

  it("shows the sole eligible server selected but waits for explicit continuation", async () => {
    sessionRef.current = { user: "42", nation: 123 };
    optionsRef.guilds = ["88"];
    renderRoute("/guild_select?returnTo=%2Fbalance");
    expect((screen.getByRole("radio", { name: "Other guild" }) as HTMLInputElement).checked).toBe(true);
    expect(transitionSessionMock).not.toHaveBeenCalled();
    const next = screen.getByRole("button", { name: "Continue to My Bank" });
    expect((next as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(next);
    expect(transitionSessionMock).toHaveBeenCalledWith("set_guild", { guild: "88" });
    sessionRef.current = { user: "42", nation: 123, guild: "88" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/balance");
  });

  it("shows an empty eligible-list recovery without an actionable selection", () => {
    sessionRef.current = { user: "42", nation: 123 };
    optionsRef.guilds = [];
    renderRoute("/guild_select");
    expect(screen.getByText(/No available servers/)).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(transitionSessionMock).not.toHaveBeenCalled();
  });

  it("discards the previous guild's destination after an unconfirmed switch that lost the selection", async () => {
    renderRoute("/guild_select?returnTo=%2Fbalance");
    fireEvent.click(screen.getByRole("radio", { name: "Other guild" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch server" }));
    sessionRef.current = { user: "42", nation: 123 };
    await act(async () => transition?.fail());
    expect(screen.getByRole("alert").textContent).toContain("Could not confirm the server change");
    expect(screen.queryByRole("button", { name: "Continue to My Bank" })).toBeNull();
    expect(screen.getByRole("heading", {name: "Select server"})).toBeTruthy();
  });

  it("resumes an eligible intended route only after selecting a previously missing guild", async () => {
    sessionRef.current = { user: "42", nation: 123 };
    renderRoute("/guild_select?returnTo=%2Fbalance");
    fireEvent.click(screen.getByRole("radio", { name: "Other guild" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to My Bank" }));
    expect(screen.queryByTestId("route")).toBeNull();
    sessionRef.current = { user: "42", nation: 123, guild: "88" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toContain("/balance");
  });

  it("discards a pending first-guild activity when another tab changes the signed-in account", async () => {
    sessionRef.current = { user: "42", nation: 123 };
    renderRoute("/guild_select?returnTo=%2Fbalance");
    expect(screen.getByRole("button", { name: "Continue to My Bank" })).toBeTruthy();
    sessionRef.current = { user: "55", nation: 456 };
    fireEvent.click(screen.getByRole("button", { name: "Verify changed session" }));
    expect(screen.queryByRole("button", { name: "Continue to My Bank" })).toBeNull();
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Other guild" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    sessionRef.current = { user: "55", nation: 456, guild: "88" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/home");
  });

  it("drops a prior registration candidate and proof failure after a scope remount, but keeps a public return", () => {
    sessionRef.current = { user: "42" };
    renderRoute({ pathname: "/unregister", search: "?returnTo=%2Fraid", state: {
      accountLinkFailed: true, accountLinkReason: "proof", registrationNation: 123,
    } });
    expect(screen.getByRole("alert").textContent).toContain("Discord Username does not match");
    expect((screen.getByRole("button", {name: "Verify & link"}) as HTMLButtonElement).disabled).toBe(false);
    sessionRef.current = { user: "55" };
    fireEvent.click(screen.getByRole("button", { name: "Verify changed session" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", {name: "Verify & link"}) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("link", {name: "Continue to Raid targets"}).getAttribute("href")).toBe("/raid");
  });

  it("uses the confirmed unlink/link operations rather than reusing a stale account query", async () => {
    renderRoute("/unregister");
    fireEvent.click(screen.getByRole("button", { name: "Verify & link" }));
    expect(transitionSessionMock).toHaveBeenCalledWith("register", { nation: "123", confirm: "true" });
    sessionRef.current = { ...sessionRef.current, registered: true, registered_nation: 123 };
    await act(async () => transition?.complete());
  });

  it("keeps a public inspected subject through a fresh token login without restoring query arguments", async () => {
    sessionRef.current = null;
    rememberAuthReturn("token", "/multi_v2/123?update=true&secret=fixture", null);
    renderRoute("/login/fixture-token");
    await waitFor(() => expect(screen.getByTestId("route").textContent).toContain("/login"));
    sessionRef.current = { user: "55", nation: 456 };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/multi_v2/123");
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
  });

  it("continues guest sign-in into the normal first-guild picker and then the intended activity", async () => {
    sessionRef.current = null;
    rememberAuthReturn("token", "/balance?privateDraft=fixture", null);
    renderRoute("/login/fixture-token");
    await waitFor(() => expect(screen.getByTestId("route").textContent).toBe("/login"));
    sessionRef.current = { user: "55", nation: 456 };
    await act(async () => transition?.complete());
    expect(screen.getByRole("button", { name: "Continue to My Bank" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Other guild" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue to My Bank" }));
    sessionRef.current = { user: "55", nation: 456, guild: "88" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/balance");
  });

  it("sends a discord-only account to real registration recovery before own-nation banking", async () => {
    sessionRef.current = null;
    rememberAuthReturn("token", "/balance", null);
    renderRoute("/login/fixture-token");
    sessionRef.current = { user: "55" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/register?returnTo=%2Fbalance");
  });

  it("does not return to a prior guild activity after a different account logs in", async () => {
    rememberAuthReturn("token", "/balance?secret=fixture", sessionRef.current as unknown as WebSession);
    renderRoute("/login/fixture-token");
    sessionRef.current = { user: "55", nation: 456, guild: "77" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/home");
  });

  it("does not transfer the old guild's activity into a new first-guild selection", async () => {
    rememberAuthReturn("token", "/announcements", sessionRef.current as unknown as WebSession);
    renderRoute("/login/fixture-token");
    await waitFor(() => expect(screen.getByTestId("route").textContent).toBe("/login"));
    sessionRef.current = { user: "42", nation: 123 };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/home");
  });

  it("rejects uncorrelated Discord callbacks without exchanging their code", async () => {
    rememberAuthReturn("discord", "/balance", null, "intended-state");
    window.history.replaceState({}, "", "/?code=fixture-code&state=wrong-state#/oauth2");
    renderRoute("/oauth2");
    await waitFor(() => expect(screen.getByTestId("notice").textContent).toBe("login-failed"));
    expect(transitionSessionMock).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it("links a selected nation directly through web registration for a Discord-only account", async () => {
    sessionRef.current = { user: "42", user_valid: false };
    renderRoute("/unregister?returnTo=%2Fbalance");
    const submit = screen.getByRole("button", { name: "Verify & link" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Copy 42 to clipboard" })).toBeTruthy();
    expect(screen.queryByText("Send login link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose nation" }));
    expect(screen.getByRole("link", { name: /Example.*Nation #123/ }).getAttribute("href")).toContain("/nation/id=123");
    fireEvent.click(submit);
    expect(transitionSessionMock).toHaveBeenCalledWith("register", { nation: "123", confirm: "true" });
    await act(async () => transition?.fail("Set your nation's Discord Username to your Discord ID, save it, then try again"));
    expect(screen.getByRole("alert").textContent).toContain("Discord Username does not match");
    fireEvent.click(screen.getByRole("button", { name: "Verify & link" }));
    sessionRef.current = { user: "42", nation: 123, registered: true, registered_nation: 123 };
    await act(async () => transition?.complete());
    expect(screen.getByRole("button", { name: "Continue to My Bank" })).toBeTruthy();
  });

  it("does not substitute another nation when a carried candidate is unavailable", () => {
    sessionRef.current = { user: "42" };
    renderRoute({ pathname: "/unregister", state: { registrationNation: 1 } });
    expect((screen.getByRole("button", { name: "Verify & link" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("link", { name: /Nation #/ })).toBeNull();
    expect(transitionSessionMock).not.toHaveBeenCalled();
  });

  it("offers the prior mail nation only as a candidate after an explicit Discord connection", async () => {
    sessionRef.current = { nation: 123 };
    rememberAuthReturn("discord", "/balance", sessionRef.current as unknown as WebSession, "fixture-state", true);
    window.history.replaceState({}, "", "/?code=fixture-code&state=fixture-state#/oauth2");
    renderRoute("/oauth2");
    sessionRef.current = { user: "42" };
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/register?returnTo=%2Fbalance");
    expect(screen.getByTestId("registration-candidate").textContent).toBe("123");
    expect(transitionSessionMock).toHaveBeenCalledTimes(1);
  });

  it("returns to sign-in after a confirmed unlink invalidates the paired credential", async () => {
    sessionRef.current = { user: "42", nation: 123, registered: true, registered_nation: 123 };
    renderRoute("/unregister");
    fireEvent.click(screen.getByRole("button", { name: "Unlink accounts" }));
    expect(transitionSessionMock).toHaveBeenCalledWith("unregister", { confirm: "true" });
    sessionRef.current = null;
    await act(async () => transition?.complete());
    expect(screen.getByTestId("route").textContent).toBe("/login");
    expect(screen.getByTestId("notice").textContent).toBe("unlinked");
  });

  it("allows a mail-authenticated nation to add Discord without forcing it for own-nation work", () => {
    sessionRef.current = { nation: 123, nation_name: "Example", guild: "77" };
    renderRoute("/unregister?returnTo=%2Fbalance");
    expect(screen.getByRole("button", { name: "Connect Discord" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue to My Bank" }).getAttribute("href")).toBe("/balance");
  });

  it("follows a verified explicit link into first guild selection", async () => {
    sessionRef.current = { user: "42", nation: 123, registered: false };
    renderRoute("/unregister?returnTo=%2Fbalance");
    fireEvent.click(screen.getByRole("button", { name: "Verify & link" }));
    sessionRef.current = { user: "42", nation: 123, registered: true, registered_nation: 123 };
    await act(async () => transition?.complete());
    expect(screen.getByRole("button", { name: "Continue to My Bank" })).toBeTruthy();
  });
});
