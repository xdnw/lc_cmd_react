import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { CM, getTypeBreakdown } from "@/utils/Command";
import { getExpressionExample, getExpressionTypeSchema, getExpressionValueSourceRef } from "./expression/expressionSchema";
import type { ExpressionValueSourceRegistry } from "./expression/expressionValueFetcher";
import { getPlaceholderExpressionDescriptor } from "./expression/expressionTypes";
import PlaceholderExpressionInput from "./PlaceholderExpressionInput";
import * as expressionValueFetcher from "./expression/expressionValueFetcher";

function renderWithQueryClient(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={client}>
      {ui}
    </QueryClientProvider>,
  );
}

// jsdom has no native scrolling; real browsers implement this method.
const scrollToDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
beforeAll(() => {
  if (!scrollToDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: () => {} });
});
afterAll(() => {
  if (!scrollToDescriptor) Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});
afterEach(() => {
  vi.restoreAllMocks();
});

function mockExpressionSources(registry: ExpressionValueSourceRegistry) {
  vi.spyOn(expressionValueFetcher, "useExpressionValueSources").mockReturnValue(registry);
}

type ExpressionControl = HTMLInputElement | HTMLTextAreaElement;

async function focusExpressionInput(
  input: ExpressionControl,
  caret = input.value.length,
  options?: { waitForSuggestions?: boolean },
) {
  await act(async () => {
    fireEvent.focus(input);
    input.setSelectionRange(caret, caret);
    fireEvent.select(input);
    fireEvent.click(input);
  });

  if (options?.waitForSuggestions === false) {
    return;
  }

  await waitFor(() => {
    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.closest("[data-command-popup-open]")?.getAttribute("data-command-popup-open")).toBe("true");
    expect(
      screen.queryByRole("listbox", { name: "Expression suggestions" })
      ?? screen.queryByRole("combobox", { name: "Search suggestions" }),
    ).toBeTruthy();
  });
}

async function clickSuggestion(name: string | RegExp) {
  const option = await screen.findByRole("option", { name });

  await act(async () => {
    fireEvent.click(option);
  });
}

async function openExpressionDropdown(input: ExpressionControl, caret = input.value.length) {
  await act(async () => {
    fireEvent.click(input);
  });

  await focusExpressionInput(input, caret, { waitForSuggestions: false });

  await waitFor(() => {
    expect(input.closest("[data-command-popup-open]")?.getAttribute("data-command-popup-open")).toBe("true");
    expect(screen.getByRole("button", { name: /browse placeholders/i })).toBeTruthy();
  });
}

describe("PlaceholderExpressionInput", () => {
  it("does not open the suggestion overlay on programmatic focus and selection, but deliberate input interaction does", async () => {
    mockExpressionSources({
      "placeholder:DBNation": { status: "ready", sourceKind: "placeholder", typeLabel: "Nation", options: [] },
      "query:DBNation": { status: "ready", sourceKind: "query-options", typeLabel: "Nation", options: [{ label: "Borg", value: "189573" }] },
    });
    renderWithQueryClient(<PlaceholderExpressionInput argName="selection" initialValue="nation:189573" setOutputValue={vi.fn()} breakdown={getTypeBreakdown(CM, "Set<DBNation>")} />);
    const input = screen.getByRole("textbox") as HTMLInputElement;
    await act(async () => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); fireEvent.select(input); });
    expect(input.closest("[data-command-popup-open]")?.getAttribute("data-command-popup-open")).toBe("false");
    await focusExpressionInput(input);
  });

  it("builds schema data from generated placeholder metadata", () => {
    const schema = getExpressionTypeSchema("DBNation");

    expect(schema?.selectors.some((selector) => selector.insertText === "nation:")).toBe(true);
    expect(schema?.filterFields.some((field) => field.key === "#vm_turns")).toBe(true);
    expect(schema?.membersByName.getalliance.returnType).toBe("DBAlliance");
  });

  it("derives examples from descriptor and schema metadata", () => {
    const descriptor = getPlaceholderExpressionDescriptor(getTypeBreakdown(CM, "TypedFunction<DBNation,String>"));

    expect(descriptor).not.toBeNull();
    expect(getExpressionExample(descriptor!, getExpressionTypeSchema(descriptor!.rootType))).toContain("{");
  });

  it("replaces mid-text member prefixes with whole-block completions", async () => {
    const setOutputValue = vi.fn();

    await act(async () => {
      renderWithQueryClient(
        <PlaceholderExpressionInput
          argName="value"
          initialValue="prefix {getalliance.getna} suffix"
          setOutputValue={setOutputValue}
          breakdown={getTypeBreakdown(CM, "TypedFunction<DBNation,String>")}
        />,
      );
    });

    const textarea = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(
      textarea,
      textarea.value.indexOf("getna") + "getna".length,
    );

    await clickSuggestion("getname");

    await waitFor(() => {
      expect(textarea.value).toBe("prefix {getalliance.getname} suffix");
    });

    expect(setOutputValue).toHaveBeenLastCalledWith("value", "prefix {getalliance.getname} suffix");
  });

  it("completes a missing closing brace when inserting a suggestion", async () => {
    const setOutputValue = vi.fn();

    await act(async () => {
      renderWithQueryClient(
        <PlaceholderExpressionInput
          argName="value"
          initialValue="prefix {getalliance.getna"
          setOutputValue={setOutputValue}
          breakdown={getTypeBreakdown(CM, "TypedFunction<DBNation,String>")}
        />,
      );
    });

    const textarea = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(textarea);

    await clickSuggestion("getname");

    await waitFor(() => {
      expect(textarea.value).toBe("prefix {getalliance.getname}");
    });

    expect(setOutputValue).toHaveBeenLastCalledWith("value", "prefix {getalliance.getname}");
  });

  it("renders metadata-derived placeholder text", () => {
    const setOutputValue = vi.fn();

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue=""
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "TypedFunction<DBNation,Double>")}
      />,
    );

    expect(screen.getByPlaceholderText(/Example:/)).toBeTruthy();
  });

  it("does not render closed-state success hints below the input", () => {
    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="*"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    expect(screen.queryByText(/All nations/i)).toBeNull();
  });

  it("keeps the add-simple action inside the placeholder dropdown", async () => {
    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue=""
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "TypedFunction<DBNation,Double>")}
      />,
    );

    expect(screen.queryByRole("button", { name: /browse placeholders/i })).toBeNull();
    const input = screen.getByRole("textbox") as HTMLInputElement;
    await openExpressionDropdown(input, 0);

    expect(screen.getByRole("button", { name: /browse placeholders/i })).toBeTruthy();
    expect(screen.queryByText(/Browse placeholder paths and append them to this expression\./i)).toBeNull();
  });

  it("opens the placeholder picker on the first add-simple click while the dropdown is focused", async () => {
    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await openExpressionDropdown(input, input.value.length);

    fireEvent.mouseDown(screen.getByRole("button", { name: /browse placeholders/i }));
    fireEvent.click(screen.getByRole("button", { name: /browse placeholders/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/search placeholder path/i)).toBeTruthy();
    });
    expect(input.closest("[data-command-popup-open]")?.getAttribute("data-command-popup-open")).toBe("false");
  });

  it("stays idle for empty values until the field is focused", async () => {
    const useExpressionValueSourcesSpy = vi.spyOn(expressionValueFetcher, "useExpressionValueSources");
    useExpressionValueSourcesSpy.mockReturnValue({});

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue=""
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    expect(useExpressionValueSourcesSpy).toHaveBeenLastCalledWith([], {}, false);

    const textarea = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(textarea, 0, { waitForSuggestions: false });

    await waitFor(() => {
      expect(useExpressionValueSourcesSpy).toHaveBeenLastCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ kind: "placeholder" }),
        ]),
        {},
        true,
      );
    });
  });

  it("does not auto-open empty suggestions on focus until the user interacts", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [
          { label: "Borg", value: "Borg" },
        ],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue=""
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await act(async () => {
      fireEvent.focus(input);
    });

    expect(screen.queryByText(/Accept: Ctrl\+Right \/ Ctrl\+Enter/i)).toBeNull();
    expect(screen.queryByRole("option", { name: "nation:" })).toBeNull();

    await act(async () => {
      fireEvent.click(input);
    });
    await focusExpressionInput(input, 0);

    expect(screen.getByText(/Accept: Ctrl\+Right \/ Ctrl\+Enter/i)).toBeTruthy();
    expect(screen.getByRole("option", { name: "nation:" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /browse placeholders/i })).toBeTruthy();
  });

  it("shows selector completions and query-backed option completions at the root", async () => {
    const setOutputValue = vi.fn();
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [
          { label: "Borg", value: "Borg", aliases: ["189573"] },
          { label: "Rose", value: "Rose" },
        ],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:Bo"
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const textarea = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(textarea);

    expect(screen.getByRole("option", { name: "Borg" })).toBeTruthy();
    expect(screen.getAllByText(/Type to match Nation options/i)).toHaveLength(1);

    await clickSuggestion("Borg");

    await waitFor(() => {
      expect(textarea.value).toBe("nation:Borg");
      expect(textarea.closest("[data-command-popup-open]")?.getAttribute("data-command-popup-open")).toBe("false");
    });
  });

  it("accepts the first suggestion on Ctrl+RightArrow without consuming Tab", async () => {
    const setOutputValue = vi.fn();
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [
          { label: "Borg", value: "Borg", aliases: ["189573"] },
          { label: "Rose", value: "Rose" },
        ],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:Bo"
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(input);

    expect(screen.getByRole("option", { name: "Borg" })).toBeTruthy();
    expect(screen.getByText(/Accept: Ctrl\+Right \/ Ctrl\+Enter/i)).toBeTruthy();
    expect(screen.queryByText(/receiver: DBNation/i)).toBeNull();

    fireEvent.keyDown(input, { key: "Tab" });
    expect(input.value).toBe("nation:Bo");

    fireEvent.keyDown(input, { key: "ArrowRight", ctrlKey: true });
    expect(input.value).toBe("nation:Borg");
    expect(setOutputValue).toHaveBeenLastCalledWith("value", "nation:Borg");
  });

  it("tracks the active suggestion with aria-activedescendant and arrow navigation from the expression field", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [
          { label: "Borg", value: "Borg" },
          { label: "Rose", value: "Rose" },
        ],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox", { name: "" }) as HTMLInputElement;
    await focusExpressionInput(input);

    expect(input.getAttribute("role")).toBe("combobox");
    expect(input.getAttribute("aria-activedescendant")).toContain("option-Borg");
    expect(screen.getByRole("option", { name: "Borg" }).getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(input, { key: "ArrowDown" });

    expect(input.getAttribute("aria-activedescendant")).toContain("option-Rose");
    expect(screen.getByRole("option", { name: "Rose" }).getAttribute("aria-selected")).toBe("true");
  });

  it("supports searching large suggestion sets without collapsing the panel", async () => {
    const setOutputValue = vi.fn();
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: Array.from({ length: 120 }, (_, index) => {
          const value = `Nation ${String(index).padStart(3, "0")}`;
          return { label: value, value };
        }),
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:"
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: "" }) as HTMLInputElement;
    await focusExpressionInput(textarea);

    const searchInput = screen.getByRole("combobox", { name: "Search suggestions" });

    await act(async () => {
      fireEvent.focus(searchInput);
      fireEvent.change(searchInput, { target: { value: "Nation 119" } });
    });

    expect(screen.getByText("1 / 120")).toBeTruthy();

    await clickSuggestion(/Nation 119/i);

    await waitFor(() => {
      expect(textarea.value).toBe("nation:Nation 119");
    });
    expect(setOutputValue).toHaveBeenLastCalledWith("value", "nation:Nation 119");
  });

  it("closes suggestions on Escape, then blurs the expression input on the next Escape", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [
          { label: "Borg", value: "Borg" },
          { label: "Rose", value: "Rose" },
        ],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    const popupShell = input.closest("[data-command-popup-open]") as HTMLElement;

    await focusExpressionInput(input);

    expect(screen.getByRole("option", { name: "Borg" })).toBeTruthy();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("option", { name: "Borg" })).toBeNull();
    expect(popupShell.getAttribute("data-command-popup-open")).toBe("false");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).not.toBe(input);
  });

  it("dismisses the suggestion-panel search on Escape and returns focus to the expression input", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: Array.from({ length: 80 }, (_, index) => {
          const value = `Nation ${String(index).padStart(3, "0")}`;
          return { label: value, value };
        }),
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(input);

    const searchInput = screen.getByRole("combobox", { name: "Search suggestions" }) as HTMLInputElement;
    await act(async () => {
      searchInput.focus();
      fireEvent.keyDown(searchInput, { key: "Escape" });
    });

    await waitFor(() => {
      expect(screen.queryByRole("combobox", { name: "Search suggestions" })).toBeNull();
      expect(document.activeElement).toBe(input);
    });
  });

  it("uses the panel search text as the worker fetch token for lazy query sources", async () => {
    const setOutputValue = vi.fn();
    const useExpressionValueSourcesSpy = vi.spyOn(expressionValueFetcher, "useExpressionValueSources");
    useExpressionValueSourcesSpy.mockImplementation((requests, searchTokensByCacheKey = {}) => {
      const querySource = requests.find((request) => request.kind === "query-options");
      const placeholderSource = requests.find((request) => request.kind === "placeholder");

      return {
        ...(placeholderSource ? {
          [placeholderSource.cacheKey]: {
            status: "ready",
            sourceKind: "placeholder",
            typeLabel: "Nation",
            options: [],
          },
        } : {}),
        ...(querySource ? {
          [querySource.cacheKey]: {
            status: "ready",
            sourceKind: "query-options",
            typeLabel: "Nation",
            options: searchTokensByCacheKey[querySource.cacheKey]
              ? [{ label: searchTokensByCacheKey[querySource.cacheKey], value: searchTokensByCacheKey[querySource.cacheKey] }]
              : [],
            optionCount: 14988,
            workerDatasetId: querySource.cacheKey,
            hasAnyMatch: true,
            hasExactMatch: false,
          },
        } : {}),
      } satisfies ExpressionValueSourceRegistry;
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:b"
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: "" }) as HTMLInputElement;
    await focusExpressionInput(textarea);

    const searchInput = screen.getByRole("combobox", { name: "Search suggestions" });

    await act(async () => {
      fireEvent.change(searchInput, { target: { value: "Nation 119" } });
    });

    await waitFor(() => {
      expect(useExpressionValueSourcesSpy).toHaveBeenLastCalledWith(
        expect.any(Array),
        { "query:DBNation": "Nation 119" },
        true,
      );
      expect(screen.getByRole("option", { name: /Nation 119/i })).toBeTruthy();
    });
  });

  it("shows the lazy search prompt immediately for very large query-backed sources", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [],
        optionCount: 14988,
        workerDatasetId: "query:DBNation",
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const textarea = screen.getByRole("textbox", { name: "" }) as HTMLInputElement;
    await focusExpressionInput(textarea);

    expect(screen.getByText(/Type 1\+ characters to search 14,988 options\./i)).toBeTruthy();
  });

  it("shows explicit invalid selector feedback instead of a generic valid hint", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [
          { label: "Borg", value: "Borg" },
        ],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="totallymadeupselector"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const textarea = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(textarea, textarea.value.length, { waitForSuggestions: false });

    expect(screen.getByText(/Unrecognized selector or option/i)).toBeTruthy();
  });

  it("keeps auto-mode invalid feedback in the compact action row", async () => {
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "query:DBNation": {
        status: "ready",
        sourceKind: "query-options",
        typeLabel: "Nation",
        options: [],
      },
    });

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="totallymadeupselector"
        setOutputValue={vi.fn()}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
        statusSlotMode="auto"
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await focusExpressionInput(input, input.value.length, { waitForSuggestions: false });

    expect(screen.getByText(/Unrecognized selector or option/i)).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /browse placeholders/i, hidden: true })).toBeTruthy();
    });
  });

  it("preserves the closing bracket when completing an empty RHS map key", async () => {
    const setOutputValue = vi.fn();
    const mapKeySource = getExpressionValueSourceRef("Map<ResourceType, Double>");
    mockExpressionSources({
      "placeholder:DBNation": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "Nation",
        options: [],
      },
      "placeholder:DBCity": {
        status: "ready",
        sourceKind: "placeholder",
        typeLabel: "City",
        options: [],
      },
      [mapKeySource.cacheKey]: {
        status: "ready",
        sourceKind: "map-key-options",
        typeLabel: "ResourceType key",
        options: [
          { label: "MONEY", value: "MONEY" },
        ],
      },
    });

    await act(async () => {
      renderWithQueryClient(
        <PlaceholderExpressionInput
          argName="value"
          initialValue="*,#score>#getCity(1).getRevenue()[]"
          setOutputValue={setOutputValue}
          breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
        />,
      );
    });

    const textarea = screen.getByRole("textbox") as HTMLInputElement;
    const cursor = textarea.value.indexOf("]");
    await focusExpressionInput(textarea, cursor);
    await act(async () => {
      textarea.setSelectionRange(cursor, cursor);
      fireEvent.click(textarea);
    });

    await waitFor(() => {
      expect(screen.getByRole("option", { name: "MONEY" })).toBeTruthy();
    });
    await clickSuggestion("MONEY");

    await waitFor(() => {
      expect(textarea.value).toBe("*,#score>#getCity(1).getRevenue()[MONEY]");
    });

    expect(setOutputValue).toHaveBeenLastCalledWith("value", "*,#score>#getCity(1).getRevenue()[MONEY]");
  });

  it("appends simple placeholders for typed functions without replacing existing text", async () => {
    const setOutputValue = vi.fn();

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="prefix "
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "TypedFunction<DBNation,String>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await openExpressionDropdown(input, input.value.length);
    fireEvent.click(screen.getByRole("button", { name: /browse placeholders/i }));
    fireEvent.change(screen.getByPlaceholderText(/search placeholder path/i), {
      target: { value: "getscore" },
    });
    fireEvent.click(screen.getByRole("option", { name: /getscore/i }));

    await waitFor(() => {
      expect(screen.getByDisplayValue("prefix {getscore}")).toBeTruthy();
    });

    expect(setOutputValue).toHaveBeenLastCalledWith("value", "prefix {getscore}");
  });

  it("appends simple placeholders to predicates using comma-separated filter syntax", async () => {
    const setOutputValue = vi.fn();

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="#score>10"
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "Predicate<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await openExpressionDropdown(input, input.value.length);
    fireEvent.click(screen.getByRole("button", { name: /browse placeholders/i }));
    fireEvent.change(screen.getByPlaceholderText(/search placeholder path/i), {
      target: { value: "getscore" },
    });
    fireEvent.click(screen.getByRole("option", { name: /getscore/i }));

    await waitFor(() => {
      expect(screen.getByDisplayValue("#score>10,#getscore")).toBeTruthy();
    });

    expect(setOutputValue).toHaveBeenLastCalledWith("value", "#score>10,#getscore");
  });

  it("appends simple placeholders to sets using selector-style comma syntax", async () => {
    const setOutputValue = vi.fn();

    renderWithQueryClient(
      <PlaceholderExpressionInput
        argName="value"
        initialValue="nation:Borg"
        setOutputValue={setOutputValue}
        breakdown={getTypeBreakdown(CM, "Set<DBNation>")}
      />,
    );

    const input = screen.getByRole("textbox") as HTMLInputElement;
    await openExpressionDropdown(input, input.value.length);
    fireEvent.click(screen.getByRole("button", { name: /browse placeholders/i }));
    fireEvent.change(screen.getByPlaceholderText(/search placeholder path/i), {
      target: { value: "getscore" },
    });
    fireEvent.click(screen.getByRole("option", { name: /getscore/i }));

    await waitFor(() => {
      expect(screen.getByDisplayValue("nation:Borg,#getscore")).toBeTruthy();
    });

    expect(setOutputValue).toHaveBeenLastCalledWith("value", "nation:Borg,#getscore");
  });
});