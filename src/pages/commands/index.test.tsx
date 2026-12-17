import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Activity, useCallback, useState } from "react";
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import CommandsPage from ".";

vi.mock("react-virtuoso", () => ({
  Virtuoso: ({ data, itemContent }: { data: unknown[]; itemContent: (index: number, item: unknown) => React.ReactNode }) => (
    <div>{data.map((item, index) => <div key={index}>{itemContent(index, item)}</div>)}</div>
  ),
}));

vi.mock("@/components/ui/copytoclipboard", () => ({
  default: () => null,
}));

vi.mock("@/utils/Command", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/utils/Command")>();
  function createCommand(path: string, description: string) {
    const lowerPath = path.toLowerCase();
    const words = new Set(lowerPath.split(/\s+/).filter(Boolean));
    const charFrequency = [...lowerPath].reduce<Record<string, number>>((frequency, char) => {
      frequency[char] = (frequency[char] ?? 0) + 1;
      return frequency;
    }, {});

    return {
      name: path,
      command: { annotations: {}, viewable: true },
      getPathString: () => path,
      getDescShort: () => description,
      getArguments: () => [],
      getCharFrequency: () => charFrequency,
      getWordFrequency: () => words,
    };
  }

  return {
    ...actual,
    CM: {
      getCommands: () => [
        createCommand("alpha", "First command"),
        createCommand("beta", "Second command"),
        createCommand("war find raid", "Find targets to raid"),
      ],
    },
  };
});

function renderCommandsPage(initialEntry = "/commands") {
  function LocationSearchProbe() {
    const location = useLocation();
    return <div data-testid="location-search">{location.search}</div>;
  }

  function CommandsShell() {
    const [hidden, setHidden] = useState(false);
    const navigate = useNavigate();
    const toggleHidden = useCallback(() => setHidden(value => !value), []);
    const newQuery = useCallback(() => void navigate("/commands?q=beta"), [navigate]);
    return (
      <>
        <LocationSearchProbe />
        <button onClick={toggleHidden}>{hidden ? "Show commands" : "Hide commands"}</button>
        <button onClick={newQuery}>New query</button>
        <Activity mode={hidden ? "hidden" : "visible"}><Outlet /></Activity>
      </>
    );
  }

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<CommandsShell />}>
          <Route path="commands" element={<CommandsPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("CommandsPage", () => {
  it("normalizes parsed state without rewriting the URL on mount", async () => {
    renderCommandsPage("/commands?q=%20alpha%20&roles=%20member%20&unused=1");

    await waitFor(() => {
      expect((screen.getByRole("combobox", { name: /command list search/i }) as HTMLInputElement).value).toBe("alpha");
    });

    expect(screen.getByTestId("location-search").textContent).toBe("?q=%20alpha%20&roles=%20member%20&unused=1");
  });

  it("retains edited search on Activity reveal and reseeds only on a new incoming query", async () => {
    renderCommandsPage("/commands?q=alpha");
    const search = await screen.findByRole("combobox", { name: /command list search/i });
    fireEvent.change(search, { target: { value: "custom search" } });
    fireEvent.click(screen.getByRole("button", { name: "Hide commands" }));
    fireEvent.click(screen.getByRole("button", { name: "Show commands" }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: /command list search/i }) as HTMLInputElement).value).toBe("custom search"));
    fireEvent.click(screen.getByRole("button", { name: "New query" }));
    await waitFor(() => expect((screen.getByRole("combobox", { name: /command list search/i }) as HTMLInputElement).value).toBe("beta"));
  });

  it("retains the selected topic on return and clears it for a new incoming query", async () => {
    renderCommandsPage();
    fireEvent.click(screen.getByRole("button", { name: "War & spies" }));
    expect(screen.getByRole("option").textContent).toContain("war find raid");
    expect(screen.queryByText("Second command")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hide commands" }));
    fireEvent.click(screen.getByRole("button", { name: "Show commands" }));
    expect(screen.getByRole("button", { name: "War & spies" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "New query" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "All commands" }).getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByRole("option").textContent).toContain("beta");
    });
  });

  it("keeps the search focused without writing free text to the URL", async () => {
    renderCommandsPage();

    const search = screen.getByRole("combobox", { name: /command list search/i }) as HTMLInputElement;
    search.focus();

    fireEvent.change(search, { target: { value: "a" } });

    await waitFor(() => {
      const currentSearch = screen.getByRole("combobox", { name: /command list search/i }) as HTMLInputElement;
      expect(currentSearch.value).toBe("a");
      expect(document.activeElement).toBe(currentSearch);
      expect(screen.getByTestId("location-search").textContent).toBe("");
    });

    fireEvent.change(document.activeElement as HTMLInputElement, { target: { value: "al" } });

    await waitFor(() => {
      const currentSearch = screen.getByRole("combobox", { name: /command list search/i }) as HTMLInputElement;
      expect(currentSearch.value).toBe("al");
      expect(document.activeElement).toBe(currentSearch);
      expect(screen.getByTestId("location-search").textContent).toBe("");
    });
  });
});