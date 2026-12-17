import { useState } from "react";
import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { TAX_EXPENSE } from "@/lib/endpoints";
import type { Argument } from "@/utils/Command";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { buildSummaryFilterSignature, type TaxExpenseSummaryFilters } from "./taxExpensesState";

const periods = [["7d", "Last 7 days"], ["30d", "Last 30 days"], ["90d", "Last 90 days"]] as const;

const requirements = [
  { name: "dontRequireGrant", label: "Require grant tag", help: "Only include transfers with #grant." },
  { name: "dontRequireTagged", label: "Require account tag", help: "Require an account tag, except for transfers sent directly by a registered alliance." },
  { name: "dontRequireExpiry", label: "Require expiry/decay", help: "Only include transfers with #expire or #decay." },
  { name: "includeDeposits", label: "Include deposits", help: "Include qualifying member deposits as income." },
] as const;

function isOn(value: string | undefined) {
  return ["1", "true", "yes"].includes(value?.toLowerCase() ?? "");
}

export function TaxExpenseSummaryFilter({
  draft, fieldKey, setDraftValue, onApply, onReset, isLoading, populationArgument = TAX_EXPENSE.endpoint.args.nationList, compactApplied,
}: {
  draft: TaxExpenseSummaryFilters;
  fieldKey: string;
  setDraftValue: (name: string, value: string) => void;
  onApply: () => void;
  onReset: () => void;
  isLoading: boolean;
  populationArgument?: Argument;
  /** On compact chart workspaces keep period and apply visible; refine the other receipt filters on demand. */
  compactApplied?: TaxExpenseSummaryFilters;
}) {
  const args = TAX_EXPENSE.endpoint.args;
  const preset = !draft.end && periods.some(([value]) => value === draft.start) ? draft.start : "custom";
  const [custom, setCustom] = useState(preset === "custom");
  const [refining, setRefining] = useState(false);
  const compact = compactApplied !== undefined;
  const activeCount = compactApplied ? Number(Boolean(compactApplied.nationList)) + requirements.filter(({ name }) => isOn(compactApplied[name])).length : 0;
  const refinementClass = compact && !refining ? "hidden @min-[650px]/tax-filter:flex" : "flex";
  const dirty = buildSummaryFilterSignature(draft) !== fieldKey;
  const chosenPeriod = custom ? "custom" : preset;
  return (
    <form className="@container/tax-filter space-y-1.5" onSubmit={event => { event.preventDefault(); if (!isLoading && draft.start && dirty) onApply(); }}>
      <div key={fieldKey} className="flex flex-wrap items-end gap-x-2 gap-y-1.5">
        <label className={compact ? "min-w-0 flex-1 @min-[650px]/tax-filter:min-w-32 @min-[650px]/tax-filter:flex-none" : "min-w-32"}>
          <span className={compact ? "sr-only @min-[650px]/tax-filter:not-sr-only @min-[650px]/tax-filter:block @min-[650px]/tax-filter:mb-0.5 text-xs text-muted-foreground" : "block mb-0.5 text-xs text-muted-foreground"}>Period</span>
          <Select className={compact ? "w-full" : undefined} aria-label="Period" value={chosenPeriod} onChange={event => {
            const choice = event.target.value;
            setCustom(choice === "custom");
            if (choice === "custom") setRefining(true);
            if (choice !== "custom") { setDraftValue("start", choice); setDraftValue("end", ""); }
          }}>
            {periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            <option value="custom">Custom dates</option>
          </Select>
        </label>
        {compact && <Button type="button" variant={refining ? "secondary" : "outline"} size="sm" className="shrink-0 pointer-coarse:min-h-9 @min-[650px]/tax-filter:hidden" aria-label="Receipt and population filters" aria-expanded={refining} onClick={() => setRefining(value => !value)}>
          <SlidersHorizontal className="size-3.5" aria-hidden="true" /> Filters{activeCount > 0 ? ` (${activeCount})` : ""}
        </Button>}
        {chosenPeriod === "custom" && (["start", "end"] as const).map(name => {
          const arg = args[name];
          const label = name === "start" ? "From" : "To (now if empty)";
          return <div key={name} role="group" aria-label={label} className={`min-w-48 flex-1 flex-col sm:max-w-64 ${compact ? `order-2 @min-[650px]/tax-filter:order-none ${refinementClass}` : ""}`}>
            <div className="mb-0.5 text-xs text-muted-foreground">{label}</div>
            <ArgInput argName={name} breakdown={arg.getTypeBreakdown()} initialValue={draft[name] ?? ""}
              setOutputValue={setDraftValue} displayMode="focus-pane" isOptional={arg.arg.optional} min={arg.arg.min} max={arg.arg.max} />
          </div>;
        })}
        <div role="group" aria-label="Population (all if empty)" className={`min-w-36 flex-1 flex-col sm:max-w-80 ${compact ? `order-2 basis-full @min-[650px]/tax-filter:order-none @min-[650px]/tax-filter:basis-auto ${refinementClass}` : ""}`}>
          <div className="mb-0.5 text-xs text-muted-foreground">Population (all if empty)</div>
          <ArgInput argName="nationList" breakdown={populationArgument.getTypeBreakdown()} initialValue={draft.nationList ?? ""}
            setOutputValue={setDraftValue} displayMode="focus-pane" isOptional={populationArgument.arg.optional} />
        </div>
        <div className="flex items-center gap-1">
          <Button type="submit" size="sm" className={compact ? "pointer-coarse:min-h-9" : undefined} disabled={isLoading || !draft.start || !dirty}>Apply</Button>
          <Button type="button" variant="outline" size="iconSm" className={compact ? "pointer-coarse:min-h-9 pointer-coarse:min-w-9" : undefined} aria-label="Reset tax filters" title="Reset tax filters" onClick={() => { setCustom(false); setRefining(false); onReset(); }}><RotateCcw className="size-3.5" /></Button>
        </div>
      </div>
      <div role="group" aria-label="Transactions included" className={`${refinementClass} flex-wrap items-center gap-x-4 gap-y-0.5 text-xs`}>
        {requirements.map(({ name, label, help }) => {
          const inverse = name !== "includeDeposits";
          const checked = inverse ? !isOn(draft[name]) : isOn(draft[name]);
          return <label key={name} title={help} className="inline-flex min-h-6 items-center gap-1.5 cursor-pointer pointer-coarse:min-h-9">
            <Input className="accent-primary" type="checkbox" checked={checked}
              onChange={event => setDraftValue(name, String(inverse ? !event.target.checked : event.target.checked))} />
            {label}
          </label>;
        })}
      </div>
    </form>
  );
}
