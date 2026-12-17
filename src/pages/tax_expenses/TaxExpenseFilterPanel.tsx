import { CompactSegmentedControl, type CompactSegmentedOption } from "@/components/ui/compact-segmented-control";
import { Select } from "@/components/ui/select";
import { TAX_EXPENSE_MAX_MOVING_AVERAGE_WINDOW, type TaxExpenseChartMode } from "./taxExpensesState";

type View = "cumulative" | "per-turn" | "average";
const modes: readonly CompactSegmentedOption<View>[] = [
  { value: "cumulative", label: "Cumulative" },
  { value: "per-turn", label: "Per turn" },
  { value: "average", label: "Moving avg", title: "Moving average" },
];

export function TaxExpenseChartControls({
  chartMode, movingAverageWindow, onChange,
}: {
  chartMode: TaxExpenseChartMode;
  movingAverageWindow: number;
  onChange: (mode: TaxExpenseChartMode, window: number) => void;
}) {
  const view = chartMode === "cumulative" ? "cumulative" : movingAverageWindow <= 1 ? "per-turn" : "average";
  function chooseView(next: View) {
    if (next === "cumulative") onChange("cumulative", movingAverageWindow);
    else onChange("moving-average", next === "per-turn" ? 1 : movingAverageWindow > 1 ? movingAverageWindow : 6);
  }
  return <div className="flex min-w-0 flex-1 items-center gap-1 @min-[650px]/tax-time:flex-none @min-[650px]/tax-time:gap-1.5">
    <CompactSegmentedControl ariaLabel="Time display" className="hidden @min-[650px]/tax-time:inline-flex" value={view} options={modes} onChange={chooseView} />
    <Select aria-label="Time display" className="min-w-0 flex-1 text-xs @min-[650px]/tax-time:hidden" value={view} onChange={event => chooseView(event.target.value as View)}>
      {modes.map(mode => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
    </Select>
    {view === "average" && <Select className="shrink-0 text-xs @min-[650px]/tax-time:text-sm" aria-label="Moving average window" value={movingAverageWindow} onChange={event => onChange("moving-average", Number(event.target.value))}>
      {Array.from({ length: TAX_EXPENSE_MAX_MOVING_AVERAGE_WINDOW - 1 }, (_, i) => i + 2).map(window =>
        <option key={window} value={window}>{window} turns</option>)}
    </Select>}
  </div>;
}
