/* eslint-disable react/jsx-no-bind */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveKnownCommandInitialValues } from "@/components/cmd/commandInitialValues";

import RaidSection from "./index";

const prefetchQueryMock = vi.fn(() => Promise.resolve(undefined));
const argInputMock = vi.fn(({
  argName,
  initialValue,
  setOutputValue,
}: {
  argName: string;
  initialValue: string;
  setOutputValue: (name: string, value: string) => void;
}) => {
  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    setOutputValue(argName, event.target.value);
  }

  return (
    <input
      aria-label={`war-finder-${argName}`}
      value={initialValue}
      onChange={handleChange}
    />
  );
});
const commandLauncherButtonMock = vi.fn(({
  commandPath,
  initialValues,
  argAliases,
  children,
  ...props
}: {
  commandPath: Parameters<typeof resolveKnownCommandInitialValues>[0];
  initialValues?: Record<string, string>;
  argAliases?: Record<string, string>;
  children: React.ReactNode;
  [key: string]: unknown;
}) => (
  <button
    type="button"
    aria-label={props["aria-label"] as string | undefined}
    data-command-path={commandPath.join(" ")}
    data-initial-values={JSON.stringify(resolveKnownCommandInitialValues(commandPath, initialValues, argAliases))}
    data-arg-aliases={JSON.stringify(argAliases ?? {})}
  >
    {children}
  </button>
));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    prefetchQuery: prefetchQueryMock,
  }),
}));

vi.mock("@/components/api/bulkwrapper", () => ({
  default: ({ endpoint, args }: { endpoint: { endpoint: { name: string } }; args: Record<string, string> }) => <div data-testid="raid-endpoint-wrapper" data-endpoint={endpoint.endpoint.name} data-args={JSON.stringify(args)} />,
}));

vi.mock("@/components/api/SessionContext", () => ({
  useSession: () => ({
    session: null,
  }),
}));

vi.mock("@/components/cmd/CommandLauncherButton", () => ({
  default: (props: Parameters<typeof commandLauncherButtonMock>[0]) => commandLauncherButtonMock(props),
}));

vi.mock("@/components/cmd/ArgInput", () => ({
  default: (props: Parameters<typeof argInputMock>[0]) => argInputMock(props),
}));

function renderRaidPage(initialEntry = "/raid/demo-nation") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/raid" element={<RaidSection />} />
        <Route path="/raid/:nation" element={<RaidSection />} />
      </Routes>
    </MemoryRouter>,
  );
}

function readButtonInitialValues(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-initial-values") ?? "{}");
}

function readButtonArgAliases(button: HTMLElement): Record<string, string> {
  return JSON.parse(button.getAttribute("data-arg-aliases") ?? "{}");
}

describe("RaidSection settings button", () => {
  beforeEach(() => {
    argInputMock.mockClear();
    prefetchQueryMock.mockClear();
    commandLauncherButtonMock.mockClear();
  });

  it("opens the raid command for raid presets with selected defaults", () => {
    renderRaidPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    const button = screen.getByRole("button", { name: /open applicants 7d settings/i });
    const initialValues = readButtonInitialValues(button);
    const argAliases = readButtonArgAliases(button);

    expect(button.getAttribute("data-command-path")).toBe("war find raid");
    expect(initialValues).toMatchObject({
      targets: "*,#position<=1",
      numResults: "25",
    });
    expect(argAliases).toMatchObject({
      nations: "targets",
      num_results: "numResults",
    });
  });

  it("switches the settings button to the unprotected command on the counter threat preset", async () => {
    renderRaidPage();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /counter threat/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open counter threat settings/i })).toBeTruthy();
    });

    const button = screen.getByRole("button", { name: /open counter threat settings/i });
    const initialValues = readButtonInitialValues(button);
    const argAliases = readButtonArgAliases(button);

    expect(button.getAttribute("data-command-path")).toBe("war find unprotected");
    expect(initialValues).toMatchObject({
      nationsToBlitzWith: "demo-nation",
      targets: "*",
      numResults: "25",
      includeAllies: "True",
      maxRelativeCounterStrength: "1.2",
    });
    expect(argAliases).toMatchObject({
      nation: "nationsToBlitzWith",
      nations: "targets",
      num_results: "numResults",
    });
  });

  it("replaces the selector token in place for raid filters that put * at the end", async () => {
    renderRaidPage("/raid/demo-nation?selector=~enemies");
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));

    fireEvent.click(screen.getByRole("radio", { name: /^weak ground$/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /open weak ground settings/i })).toBeTruthy();
    });

    const button = screen.getByRole("button", { name: /open weak ground settings/i });
    expect(readButtonInitialValues(button)).toMatchObject({
      targets: "#tankpct<0.2,#soldierpct<0.4,~enemies",
      numResults: "25",
      weakground: "True",
    });
  });
  it("moves through presets with arrow keys", async () => {
    renderRaidPage();
    const first = screen.getByRole("radio",{ name: /applicants 7d/i });
    first.focus();
    fireEvent.keyDown(first,{key:"ArrowRight"});
    await waitFor(() => expect(screen.getByRole("radio",{name:"All inactive"}).getAttribute("aria-checked")).toBe("true"));
  });
  it("only mounts the current finder and commits typed options deliberately", async () => {
    renderRaidPage();
    const wrapper = screen.getByTestId("raid-endpoint-wrapper");
    expect(screen.getAllByTestId("raid-endpoint-wrapper")).toHaveLength(1);
    expect(prefetchQueryMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /refine search/i }));
    fireEvent.change(screen.getByLabelText("Results"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Minimum inactivity"), { target: { value: "2d" } });
    expect(JSON.parse(wrapper.getAttribute("data-args") ?? "{}").num_results).toBe("25");
    const command = screen.getByRole("button", {name:/open applicants 7d settings/i});
    expect(readButtonInitialValues(command)).toMatchObject({numResults:"12"});
    fireEvent.click(screen.getByRole("button", { name: /apply filters/i }));
    await waitFor(() => expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args") ?? "{}")).toMatchObject({ num_results: "12", time_inactive: "timediff:172800000", nation: "demo-nation" }));
    expect(prefetchQueryMock).not.toHaveBeenCalled();
  });
  it("uses percentage input for the unprotected threat cap but sends a multiplicative ratio", async () => {
    renderRaidPage();
    fireEvent.click(screen.getByRole("radio", {name:"Counter threat"}));
    fireEvent.click(screen.getByRole("button", {name:/refine search/i}));
    const threat = screen.getByLabelText("Max counter threat (%)") as HTMLInputElement;
    expect(threat.value).toBe("120");
    fireEvent.change(threat, {target:{value:"90"}});
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args") ?? "{}").maxRelativeCounterStrength).toBe("1.2");
    fireEvent.click(screen.getByRole("button", {name:/apply filters/i}));
    await waitFor(() => expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args") ?? "{}").maxRelativeCounterStrength).toBe("0.9"));
  });

  it("switches to reward endpoints without forwarding the generic selector or other preset flags", async () => {
    renderRaidPage("/raid/demo-nation?selector=~enemies");
    fireEvent.click(screen.getByRole("radio", {name:"Treasures"}));
    const wrapper = screen.getByTestId("raid-endpoint-wrapper");
    expect(wrapper.getAttribute("data-endpoint")).toBe("treasure");
    expect(JSON.parse(wrapper.getAttribute("data-args")!)).toEqual({nation:"demo-nation", numResults:"5"});
    fireEvent.click(screen.getByRole("button", {name:"Refine search"}));
    expect(screen.queryByText("Target scope")).toBeNull();
    expect(screen.queryByLabelText("Minimum inactivity")).toBeNull();
    expect(screen.queryByText("Bounty types")).toBeNull();
    fireEvent.click(screen.getByLabelText("Weaker targets only"));
    fireEvent.click(screen.getByLabelText("Ignore DNR policy"));
    fireEvent.change(screen.getByLabelText("Results"), {target:{value:"12"}});
    const command = screen.getByRole("button",{name:"Open Treasures settings"});
    expect(command.getAttribute("data-command-path")).toBe("war find treasure");
    expect(readButtonInitialValues(command)).toMatchObject({onlyWeaker:"True",ignoreDNR:"True",numResults:"12"});
    expect(readButtonInitialValues(command)).not.toHaveProperty("nation");
    fireEvent.click(screen.getByRole("button",{name:"Apply filters"}));
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!)).toEqual({numResults:"12",onlyWeaker:"True",ignoreDNR:"True",nation:"demo-nation"});
    fireEvent.click(screen.getByRole("radio", {name:"Bounties"}));
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!)).toEqual({numResults:"5",nation:"demo-nation"});
    fireEvent.click(screen.getByRole("button",{name:"Refine search"}));
    expect(screen.queryByText("Target scope")).toBeNull();
    expect(screen.getByRole("checkbox",{name:"Nuclear"})).toHaveProperty("checked",true);
    for (const label of ["Ordinary","Attrition","Nuclear"]) fireEvent.click(screen.getByRole("checkbox",{name:label}));
    expect(screen.getByRole("checkbox",{name:"Raid"})).toHaveProperty("disabled",true);
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!)).not.toHaveProperty("bountyTypes");
    const bountyCommand = screen.getByRole("button",{name:"Open Bounties settings"});
    expect(bountyCommand.getAttribute("data-command-path")).toBe("war find bounty");
    expect(readButtonInitialValues(bountyCommand)).toMatchObject({bountyTypes:"RAID"});
    fireEvent.click(screen.getByRole("button",{name:"Apply filters"}));
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!)).toEqual({numResults:"5",bountyTypes:"RAID",nation:"demo-nation"});
    fireEvent.click(screen.getByRole("button",{name:"Refine search"}));
    fireEvent.click(screen.getByRole("button",{name:"Reset options"}));
    fireEvent.click(screen.getByRole("button",{name:"Apply filters"}));
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!)).not.toHaveProperty("bountyTypes");
    fireEvent.click(screen.getByRole("radio", {name:"Treasures"}));
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!)).toMatchObject({numResults:"12",onlyWeaker:"True"});
    fireEvent.click(screen.getByRole("radio", {name:"All inactive"}));
    expect(JSON.parse(screen.getByTestId("raid-endpoint-wrapper").getAttribute("data-args")!).nations).toBe("~enemies");
  });

});
