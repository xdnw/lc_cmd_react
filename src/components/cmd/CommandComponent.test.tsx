import { createRef, useCallback, useEffect } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const argInputMounts = new Map<string, number>();
const allowAllArguments = () => true;
const excludeNationArgument = (arg: { name: string }) => arg.name !== "nation";
const noopSetOutput = vi.fn();
const { scrollToIndexSpy } = vi.hoisted(() => ({
  scrollToIndexSpy: vi.fn(),
}));

vi.mock("react-virtuoso", async () => {
  const React = await import("react");

  const Virtuoso = React.forwardRef(({
    data,
    itemContent,
    rangeChanged,
  }: {
    data: unknown[];
    itemContent: (index: number, item: unknown) => React.ReactNode;
    rangeChanged?: (range: { startIndex: number; endIndex: number }) => void;
  }, ref: React.ForwardedRef<{ scrollToIndex: (options: { index: number }) => void }>) => {
    const initialEnd = Math.min(data.length - 1, 9);
    const [visibleRange, setVisibleRange] = React.useState({ startIndex: 0, endIndex: initialEnd });

    React.useEffect(() => {
      rangeChanged?.(visibleRange);
    }, [rangeChanged, visibleRange]);

    React.useImperativeHandle(ref, () => ({
      scrollToIndex: ({ index }: { index: number }) => {
        scrollToIndexSpy(index);
        setVisibleRange({ startIndex: index, endIndex: index });
      },
    }), []);

    return (
      <div data-testid="virtuoso-list">
        {data.slice(visibleRange.startIndex, visibleRange.endIndex + 1).map((item, offset) => (
          <div key={visibleRange.startIndex + offset}>
            {itemContent(visibleRange.startIndex + offset, item)}
          </div>
        ))}
      </div>
    );
  });

  return {
    Virtuoso,
  };
});

vi.mock("../../utils/Command", () => ({
  Argument: class Argument {},
  BaseCommand: class BaseCommand {},
}));

vi.mock("./ArgInput", () => ({
  default: ({
    argName,
    initialValue,
    setOutputValue,
  }: {
    argName: string;
    initialValue: string;
    setOutputValue: (name: string, value: string) => void;
  }) => {
    useEffect(() => {
      argInputMounts.set(argName, (argInputMounts.get(argName) ?? 0) + 1);
    }, [argName]);

    const handleChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
      setOutputValue(argName, event.currentTarget.value);
    }, [argName, setOutputValue]);

    return (
      <input
        aria-label={argName}
        value={initialValue}
        onChange={handleChange}
      />
    );
  },
}));

vi.mock("../layout/DialogContext", () => ({
  useDialog: () => ({
    showDialog: vi.fn(),
  }),
}));

import CommandComponent, { type CommandComponentHandle } from "./CommandComponent";

function makeClipboardEventPayload(text: string) {
  return {
    clipboardData: {
      getData: (type: string) => (type === "text" ? text : ""),
    },
  };
}

function getCommandRoot() {
  const root = document.querySelector('[data-command-root="true"]');
  if (!(root instanceof HTMLElement)) {
    throw new Error("Expected command root to be rendered");
  }
  return root;
}

function createArg(name: string) {
  return createArgWithOptions(name);
}

function createArgWithOptions(
  name: string,
  options?: {
    element?: string;
    optional?: boolean;
    breakdown?: { element: string; annotations: null; child: unknown[] | null; getOptionData?: () => { options?: string[] } };
  },
) {
  const getTypeBreakdownSpy = vi.fn(() => options?.breakdown ?? ({
    element: options?.element ?? "String",
    annotations: null,
    child: null,
    getOptionData: () => ({}),
  }));
  return {
    name,
    arg: { name, type: options?.element ?? "String", optional: options?.optional ?? false, group: undefined, desc: "" },
    getTypeBreakdown: getTypeBreakdownSpy,
    getExamples: () => [],
    getTypeDesc: () => "",
    getTypeBreakdownSpy,
  };
}

function toIso88591DoubleBlob(values: number[]) {
  const bytes = new Uint8Array(values.length * 8);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => {
    view.setFloat64(index * 8, value, false);
  });

  return String.fromCharCode(...bytes);
}

function createCommand(name: string, args: ReturnType<typeof createArgWithOptions>[]) {
  return {
    name,
    command: { groups: [], group_descs: [] },
    getArguments: () => args,
    getPathString: () => name,
  };
}

describe("CommandComponent", () => {
  beforeEach(() => {
    argInputMounts.clear();
    scrollToIndexSpy.mockReset();
    noopSetOutput.mockReset();
  });

  it("discloses optional arguments without reseeding edited or bound values", () => {
    const command = createCommand("compact", [createArg("nation"), createArgWithOptions("list", { optional: true }), createArgWithOptions("sort", { optional: true })]);
    const setOutput = vi.fn();
    render(<CommandComponent command={command as never} compactExecution filterArguments={allowAllArguments} initialValues={{nation: "nation:7"}} setOutput={setOutput} />);
    expect(screen.queryByRole("textbox", { name: "list" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "nation" }), {target: {value: "nation:8"}});
    fireEvent.change(screen.getByRole("combobox", {name: "Optional arguments"}), {target: {value: "arg:list"}});
    expect(screen.queryByRole("textbox", {name: "sort"})).toBeNull();
    fireEvent.change(screen.getByRole("textbox", {name: "list"}), {target: {value: "True"}});
    fireEvent.click(screen.getByRole("button", {name: "Sort"}));
    fireEvent.change(screen.getByRole("combobox", {name: "Optional arguments"}), {target: {value: "hide"}});
    expect((screen.getByRole("textbox", {name: "nation"}) as HTMLInputElement).value).toBe("nation:8");
    expect((screen.getByRole("textbox", {name: "list"}) as HTMLInputElement).value).toBe("True");
    expect(screen.queryByRole("textbox", {name: "sort"})).toBeNull();
    expect(setOutput.mock.calls).toEqual([["nation", "nation:8"], ["list", "True"]]);
    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/compact sort:cities"));
    expect((screen.getByRole("textbox", {name: "sort"}) as HTMLInputElement).value).toBe("cities");
    expect((screen.getByRole("textbox", {name: "nation"}) as HTMLInputElement).value).toBe("");
    expect(setOutput).toHaveBeenCalledWith("list", "");
    expect(setOutput).toHaveBeenCalledWith("nation", "");
  });

  it("keeps help local and preserves explicit false while hiding unset options", () => {
    const first = createArgWithOptions("first", { optional: true, element: "boolean" });
    first.arg.desc = "First description";
    const second = createArgWithOptions("second", { optional: true });
    second.arg.desc = "Second description";
    render(<CommandComponent command={createCommand("options", [first, second]) as never}
      compactExecution filterArguments={allowAllArguments} initialValues={{first: "False"}} setOutput={noopSetOutput} />);
    expect((screen.getByRole("textbox", {name: "first"}) as HTMLInputElement).value).toBe("False");
    fireEvent.click(screen.getByRole("button", {name: "Second"}));
    fireEvent.click(screen.getByRole("button", {name: "Help for First"}));
    expect(screen.getByText("First description")).toBeTruthy();
    expect(screen.queryByText("Second description")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", {name: "Optional arguments"}), {target: {value: "hide"}});
    expect((screen.getByRole("textbox", {name: "first"}) as HTMLInputElement).value).toBe("False");
    expect(screen.queryByRole("textbox", {name: "second"})).toBeNull();
  });

  it("keeps a fixed binding when a full pasted command omits it and refuses a conflicting binding", () => {
    const command = createCommand("bound", [createArg("nation"), createArgWithOptions("cities", { optional: true })]);
    const setOutput = vi.fn();
    render(<CommandComponent command={command as never} compactExecution filterArguments={excludeNationArgument}
      initialValues={{nation: "nation:7", cities: "2"}} setOutput={setOutput} />);
    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/bound cities:3"));
    expect(setOutput).toHaveBeenCalledWith("cities", "3");
    expect(setOutput).not.toHaveBeenCalledWith("nation", "");
    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/bound nation:nation:8 cities:4"));
    expect(screen.getByRole("alert").textContent).toContain("changes Nation");
    expect((screen.getByRole("textbox", {name: "cities"}) as HTMLInputElement).value).toBe("3");
    expect(setOutput).not.toHaveBeenCalledWith("nation", "nation:8");
  });

  it("renders inputs immediately and reuses cached breakdowns across focus rerenders", () => {
    const firstArg = createArg("first");
    const secondArg = createArg("second");
    const command = createCommand("perf-regression", [firstArg, secondArg]);

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="focus-pane"
        setOutput={noopSetOutput}
      />,
    );

    expect(firstArg.getTypeBreakdownSpy).toHaveBeenCalledTimes(1);
    expect(secondArg.getTypeBreakdownSpy).toHaveBeenCalledTimes(1);

    const inputs = screen.getAllByRole("textbox");
    expect(inputs).toHaveLength(2);

    fireEvent.focus(inputs[0]);

    expect(screen.getByTestId("focus-info-bar").textContent).toContain("first");

    expect(firstArg.getTypeBreakdownSpy).toHaveBeenCalledTimes(1);
    expect(secondArg.getTypeBreakdownSpy).toHaveBeenCalledTimes(1);
  });

  it("defers focus-pane helper updates until pointer interactions finish", async () => {
    const firstArg = createArg("first");
    firstArg.arg.desc = "First help";
    const secondArg = createArg("second");
    secondArg.arg.desc = "Second help";

    render(
      <CommandComponent
        command={createCommand("pointer-focus", [firstArg, secondArg]) as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="focus-pane"
        virtualizationMode="off"
        setOutput={noopSetOutput}
      />,
    );

    const firstInput = screen.getByRole("textbox", { name: "first" });

    fireEvent.pointerDown(firstInput);
    fireEvent.focus(firstInput);

    expect(screen.queryByTestId("focus-info-bar")).toBeNull();

    fireEvent.pointerUp(window);

    await waitFor(() => {
      expect(screen.getByTestId("focus-info-bar").textContent).toContain("first");
    });
  });

  it("keeps keyboard focus updates immediate in focus-pane mode", () => {
    const firstArg = createArg("first");
    firstArg.arg.desc = "First help";

    render(
      <CommandComponent
        command={createCommand("keyboard-focus", [firstArg]) as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="focus-pane"
        virtualizationMode="off"
        setOutput={noopSetOutput}
      />,
    );

    const firstInput = screen.getByRole("textbox", { name: "first" });
    fireEvent.focus(firstInput);

    expect(screen.getByTestId("focus-info-bar").textContent).toContain("first");
  });

  it("preserves parent-owned field values across rerenders without remounting the row", () => {
    const arg = createArg("name");
    const command = createCommand("stable-row", [arg]);
    const setOutput = vi.fn();

    const { rerender } = render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    const input = screen.getByRole("textbox", { name: "name" });
    fireEvent.change(input, { target: { value: "edited" } });

    expect((screen.getByRole("textbox", { name: "name" }) as HTMLInputElement).value).toBe("edited");
    expect(setOutput).toHaveBeenLastCalledWith("name", "edited");
    expect(argInputMounts.get("name")).toBe(1);

    rerender(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="focus-pane"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    expect((screen.getByRole("textbox", { name: "name" }) as HTMLInputElement).value).toBe("edited");
    expect(argInputMounts.get("name")).toBe(1);
  });

  it("preserves explicit false for optional binary booleans when parsing a pasted command", () => {
    const arg = createArgWithOptions("enabled", { element: "boolean", optional: true });
    const command = createCommand("optional-bool", [arg]);
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/optional-bool enabled:False"));
    expect(setOutput).toHaveBeenLastCalledWith("enabled", "False");
  });

  it("keeps false output for required binary booleans when parsing a pasted command", () => {
    const arg = createArgWithOptions("enabled", { element: "boolean", optional: false });
    const command = createCommand("required-bool", [arg]);
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/required-bool enabled:False"));
    expect(setOutput).toHaveBeenLastCalledWith("enabled", "False");
  });

  it("drops neutral tri-state output when parsing a pasted command", () => {
    const arg = createArgWithOptions("state", { element: "Boolean", optional: true });
    const command = createCommand("optional-tristate", [arg]);
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/optional-tristate state:0"));
    expect(setOutput).toHaveBeenLastCalledWith("state", "");

    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/optional-tristate state:False"));
    expect(setOutput).toHaveBeenLastCalledWith("state", "False");
  });

  it("normalizes structured initial values before seeding output", async () => {
    const keyOptions = ["GROUND", "VICTORY", "FORTIFY"];
    const keyBreakdown = {
      element: "AttackType",
      annotations: null,
      child: null,
      getOptionData: () => ({ options: keyOptions }),
    };
    const valueBreakdown = {
      element: "Double",
      annotations: null,
      child: null,
      getOptionData: () => ({}),
    };
    const arg = createArgWithOptions("warchest", {
      element: "Map",
      breakdown: {
        element: "Map",
        annotations: null,
        child: [keyBreakdown, valueBreakdown],
      },
    });
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={createCommand("seed-normalization", [arg]) as never}
        filterArguments={allowAllArguments}
        initialValues={{ warchest: toIso88591DoubleBlob([1.5, 2.5, 3.5]) }}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    await waitFor(() => {
      expect(setOutput).toHaveBeenCalledWith("warchest", "{GROUND=1.5,VICTORY=2.5,FORTIFY=3.5}");
    });
  });

  it("does not intercept paste into editable fields", () => {
    const arg = createArg("url");
    const command = createCommand("paste-target", [arg]);
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    fireEvent.paste(screen.getByRole("textbox", { name: "url" }), makeClipboardEventPayload("/paste-target url:https://example.com"));

    expect(setOutput).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores non-command text pasted on the command shell", () => {
    const arg = createArg("url");
    const command = createCommand("paste-target", [arg]);
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("https://example.com?q=url:test"));

    expect(setOutput).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a recoverable inline paste error without discarding current field edits", () => {
    const arg = createArg("name");
    const command = createCommand("paste-target", [arg]);
    const setOutput = vi.fn();

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={setOutput}
      />,
    );

    const input = screen.getByRole("textbox", { name: "name" });
    fireEvent.change(input, { target: { value: "draft" } });
    expect((input as HTMLInputElement).value).toBe("draft");

    fireEvent.paste(getCommandRoot(), makeClipboardEventPayload("/paste-target unknown:nope"));

    expect(screen.getByRole("alert").textContent).toContain("does not have an argument named \"unknown\"");
    expect((screen.getByRole("textbox", { name: "name" }) as HTMLInputElement).value).toBe("draft");

    fireEvent.change(screen.getByRole("textbox", { name: "name" }), { target: { value: "retry" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("exposes argument search and focus through its imperative handle", () => {
    const userArg = createArg("user");
    userArg.arg.desc = "Select a user";
    const noteArg = createArg("note");
    noteArg.arg.desc = "Write a note";
    const command = createCommand("jump-targets", [userArg, noteArg]);
    const ref = createRef<CommandComponentHandle>();

    render(
      <CommandComponent
        ref={ref}
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={noopSetOutput}
      />,
    );

    expect(ref.current?.searchArgs("use").bestMatch).toBe("user");
    expect(ref.current?.focusArg("note")).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "note" }));
  });

  it("keeps shell jump search centered on argument identity instead of description text", () => {
    const cityArg = createArg("city");
    cityArg.arg.desc = "Used for sheets or formatted messages";
    const userArg = createArg("user");
    userArg.arg.desc = "A discord user mention";
    const ref = createRef<CommandComponentHandle>();
    const command = createCommand("name-first-jump", [cityArg, userArg]);

    render(
      <CommandComponent
        ref={ref}
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        virtualizationMode="off"
        setOutput={noopSetOutput}
      />,
    );

    const match = ref.current?.searchArgs("u");
    expect(match?.bestMatch).toBe("user");
    expect(match?.matches[0]).toBe("user");
  });

  it("focuses offscreen arguments through the imperative handle when rows are virtualized", async () => {
    const args = Array.from({ length: 35 }, (_, index) => createArg(`arg-${index + 1}`));
    const command = createCommand("virtual-jump", args);
    const ref = createRef<CommandComponentHandle>();

    render(
      <CommandComponent
        ref={ref}
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{}}
        displayMode="card"
        setOutput={noopSetOutput}
      />,
    );

    expect(screen.queryByRole("textbox", { name: "arg-35" })).toBeNull();

    await act(async () => {
      expect(ref.current?.focusArg("arg-35")).toBe(true);
    });

    const target = await screen.findByRole("textbox", { name: "arg-35" });
    await waitFor(() => {
      expect(scrollToIndexSpy).toHaveBeenCalledWith(expect.any(Number));
      expect(document.activeElement).toBe(target);
    });
  });

  it("uses shared edge-arrow checks to move between arguments", () => {
    const firstArg = createArg("first");
    const secondArg = createArg("second");
    const thirdArg = createArg("third");
    const command = {
      name: "edge-arrows",
      command: { groups: [], group_descs: [] },
      getArguments: () => [firstArg, secondArg, thirdArg],
    };

    render(
      <CommandComponent
        command={command as never}
        filterArguments={allowAllArguments}
        initialValues={{ first: "a", second: "b", third: "c" }}
        displayMode="card"
        virtualizationMode="off"
        setOutput={noopSetOutput}
      />,
    );

    const firstInput = screen.getByRole("textbox", { name: "first" }) as HTMLInputElement;
    const secondInput = screen.getByRole("textbox", { name: "second" }) as HTMLInputElement;
    const thirdInput = screen.getByRole("textbox", { name: "third" }) as HTMLInputElement;

    firstInput.focus();
    firstInput.setSelectionRange(firstInput.value.length, firstInput.value.length);
    fireEvent.keyDown(firstInput, { key: "ArrowRight" });
    expect(document.activeElement).toBe(secondInput);

    fireEvent.keyDown(secondInput, { key: "ArrowDown" });
    expect(document.activeElement).toBe(thirdInput);

    thirdInput.setSelectionRange(0, 0);
    fireEvent.keyDown(thirdInput, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(secondInput);

    fireEvent.keyDown(secondInput, { key: "ArrowUp" });
    expect(document.activeElement).toBe(firstInput);
  });
});
