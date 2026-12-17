import { useCallback, useMemo, useState, type ChangeEvent, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import ConfirmCommandActionButton from "@/components/cmd/ConfirmCommandActionButton";
import type { CommandActionResult } from "@/components/cmd/CommandActionButton";
import { RenderResponse } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Loading from "@/components/ui/loading";
import { REQUIRED_TAX_RATES } from "@/lib/endpoints";
import { useScopeGeneration } from "@/lib/sessionScope";
import { useGuildSettingsData } from "@/pages/settings/useGuildSettingsData";
import type { SettingRow } from "@/pages/settings/settingsDomain";
import { bracketRates } from "./currentTaxBrackets";
import type { CurrentTaxCatalog } from "./TaxBracketActions";
import { TaxRateFields } from "./TaxPolicyMemberActions";
import { parsePolicyRules, serializePolicyRules, validatePolicyRules, splitRate, validRatePair, type Rule } from "./taxPolicy";

const TAX_SETTINGS = [
  { key: "REQUIRED_TAX_BRACKET", title: "In-game bracket rules", edit: "Edit bracket rules", kind: "bracket" },
  { key: "REQUIRED_INTERNAL_TAXRATE", title: "Deposit credit rules", edit: "Edit credit rules", kind: "credit" },
  { key: "TAX_BASE", title: "Default credit rate", edit: "Edit default rate", kind: "base" },
] as const;
type Policy = typeof TAX_SETTINGS[number];
const INFO_COMMAND: ["settings", "info"] = ["settings", "info"];
const CLEAR_COMMAND: ["settings", "delete"] = ["settings", "delete"];

function ruleLabel(rule: Rule, policy: Policy, catalog: CurrentTaxCatalog) {
  if (policy.kind !== "bracket") return rule.target;
  const bracket = catalog.byId.get(Number(rule.target));
  return bracket ? `${bracket.name} · ${bracketRates(bracket)}` : `#${rule.target}`;
}

function rawValue(row: SettingRow): string {
  return row.value.rawText || row.value.inherited?.rawText || "";
}
function settingSignature(row: SettingRow) {
  return JSON.stringify([row.value.rawText, row.value.inherited?.rawText, row.value.unreadable, row.flags.isAllowed]);
}

function RulesFields({ kind, initial, catalog, onChange, disabled }: {
  kind: "bracket" | "credit"; initial: string; catalog: CurrentTaxCatalog;
  onChange: (value: string) => void; disabled?: boolean;
}) {
  const [rows, setRows] = useState(() => parsePolicyRules(initial));
  const update = useCallback((next: Rule[]) => { setRows(next); onChange(serializePolicyRules(next)); }, [onChange]);
  const replace = useCallback((index: number, change: Partial<Rule>) => update(rows.map((row, i) => i === index ? { ...row, ...change } : row)), [rows, update]);
  const move = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const index = Number(event.currentTarget.dataset.index);
    const offset = Number(event.currentTarget.dataset.offset);
    const next = [...rows];
    const target = index + offset;
    if (target < 0 || target >= rows.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  }, [rows, update]);
  const changeFilter = useCallback((event: ChangeEvent<HTMLInputElement>) => replace(Number(event.currentTarget.dataset.index), { filter: event.target.value }), [replace]);
  const changeTarget = useCallback((event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => replace(Number(event.currentTarget.dataset.index), { target: event.target.value }), [replace]);
  const remove = useCallback((event: MouseEvent<HTMLButtonElement>) => update(rows.filter((_, i) => i !== Number(event.currentTarget.dataset.index))), [rows, update]);
  const add = useCallback(() => update([...rows, { filter: "", target: "" }]), [rows, update]);
  return <div className="space-y-1">
    <div className="hidden sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(7rem,1fr)_auto] gap-2 text-xs font-medium text-muted-foreground">
      <span>Filter · first match wins</span><span>{kind === "bracket" ? "Bracket" : "Money / resources"}</span><span className="w-20" />
    </div>
    <p className="text-xs text-muted-foreground sm:hidden">First matching filter wins.</p>
    {rows.map((row, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(7rem,1fr)_auto] items-start gap-x-2 gap-y-1 border-t border-border/50 py-1">
      <Input aria-label={`Filter ${index + 1}`} value={row.filter} data-index={index} onChange={changeFilter}
        disabled={disabled} placeholder="#cities>=15" className="col-span-2 min-w-0 font-mono text-xs sm:col-span-1" />
      {kind === "bracket" ? <select aria-label={`Bracket ${index + 1}`} value={row.target.trim()} data-index={index} onChange={changeTarget}
        disabled={disabled || catalog.query.isPending} className="h-7 w-full min-w-0 rounded-sm border border-input bg-background px-1 text-xs">
        <option value="">Choose bracket…</option>
        {row.target && !catalog.byId.has(Number(row.target)) && <option value={row.target.trim()}>#{row.target} (unavailable)</option>}
        {catalog.brackets.map(bracket => <option key={bracket.id} value={bracket.id}>
          {bracket.name} · {bracketRates(bracket)} {catalog.allianceIds.length > 1 ? ` · ${catalog.alliances.get(bracket.allianceId)}` : ""}
        </option>)}
      </select> : <Input aria-label={`Credit rate ${index + 1}`} value={row.target} data-index={index} onChange={changeTarget} placeholder="25/25" disabled={disabled} />}
      <div className="flex items-center gap-0.5">
        <Button type="button" size="icon" variant="ghost" aria-label={`Move rule ${index + 1} up`} disabled={disabled || index === 0} data-index={index} data-offset={-1} onClick={move} className="size-7"><ArrowUp className="size-4" /></Button>
        <Button type="button" size="icon" variant="ghost" aria-label={`Move rule ${index + 1} down`} disabled={disabled || index === rows.length - 1} data-index={index} data-offset={1} onClick={move} className="size-7"><ArrowDown className="size-4" /></Button>
        <Button type="button" size="icon" variant="ghost" aria-label={`Remove rule ${index + 1}`} disabled={disabled} data-index={index} onClick={remove} className="size-7"><Trash2 className="size-4" /></Button>
      </div>
    </div>)}
    <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={add}><Plus className="size-4" /> Add rule</Button>
  </div>;
}

function PolicyEditorFields({ kind, initial, catalog, disabled, setOutput }: {
  kind: Policy["kind"]; initial: string; catalog: CurrentTaxCatalog; disabled: boolean; setOutput: (key: string, value: string) => void;
}) {
  const [rate, setRate] = useState(() => splitRate(initial || (kind === "base" ? "100/100" : "")));
  const changeRate = useCallback((next: ReturnType<typeof splitRate>) => { setRate(next); setOutput("value", `${next.money}/${next.resources}`); }, [setOutput]);
  const changeRules = useCallback((raw: string) => setOutput("value", raw), [setOutput]);
  return kind === "base" ? <TaxRateFields rate={rate} minimum={0} disabled={disabled} onChange={changeRate} />
    : <RulesFields kind={kind} initial={initial} catalog={catalog} disabled={disabled} onChange={changeRules} />;
}

function PolicyEditor({ row, policy, catalog, onRefresh, onClose }: {
  row: SettingRow; policy: Policy; catalog: CurrentTaxCatalog; onRefresh: (key: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [initial] = useState(() => rawValue(row));
  const [signature] = useState(() => settingSignature(row));
  const [readingBack, setReadingBack] = useState(false);
  const [readbackError, setReadbackError] = useState<string | null>(null);
  const bracketIds = useMemo(() => new Set(catalog.brackets.map(bracket => bracket.id)), [catalog.brackets]);
  const stale = signature !== settingSignature(row);
  const blocked = !row.flags.isAllowed || stale || readingBack || Boolean(readbackError) || (policy.kind === "bracket" && (catalog.query.isFetching || Boolean(catalog.query.error)));
  const refresh = useCallback(() => {
    setReadingBack(true);
    void onRefresh(row.settingKey).then(setReadbackError).catch(() => setReadbackError("Could not refresh policy. Reopen before retrying.")).finally(() => setReadingBack(false));
  }, [onRefresh, row.settingKey]);
  const defaultRate = policy.kind === "base";
  const draftError = useCallback((values: Record<string, string | string[]>) => {
    const raw = typeof values.value === "string" ? values.value : "";
    if (raw === initial) return "Change the value before saving.";
    return policy.kind === "base"
      ? (!/^\d+\/\d+$/.test(raw) || !validRatePair(splitRate(raw), 0) ? "Enter both rates from 0 to 100." : undefined)
      : validatePolicyRules(parsePolicyRules(raw), policy.kind, bracketIds);
  }, [initial, policy.kind, bracketIds]);
  const renderFields = useCallback(({ setOutput }: { setOutput: (key: string, value: string) => void }) =>
    <PolicyEditorFields kind={policy.kind} initial={initial} catalog={catalog} disabled={blocked} setOutput={setOutput} />, [policy.kind, initial, catalog, blocked]);
  return <div className="space-y-2 py-2">
    {row.value.inherited && <p className="text-xs text-muted-foreground">Saving replaces the inherited value for this server.</p>}
    {defaultRate && <p className="text-sm text-amber-700 dark:text-amber-300">Changing this default also recalculates deposits from past tax records without an internal rate.</p>}
    {stale && <p role="status" className="text-xs text-muted-foreground">Saved policy has changed. Close and reopen to edit its current value.</p>}
    {readbackError && <p role="alert" className="text-xs text-destructive">{readbackError}</p>}
    <CommandDialogForm commandPath={INFO_COMMAND} initialValues={{ key: row.settingKey, value: initial }}
      runLabel="Save" showCommandTitle={false} shellHint="" runDisabled={blocked}
      onReadback={refresh} readbackAllResults
      draftError={draftError} extraActions={<Button size="sm" variant="ghost" onClick={onClose}>Close editor</Button>}>
      {renderFields}
    </CommandDialogForm>
  </div>;
}

function ClearPolicyButton({ policy, disabled, onStart, onResult }: { policy: Policy; disabled: boolean; onStart: (key: string) => void; onResult: (key: string, result: CommandActionResult) => void }) {
  const start = useCallback(() => onStart(policy.key), [onStart, policy.key]);
  const complete = useCallback((result: CommandActionResult) => onResult(policy.key, result), [onResult, policy.key]);
  return <ConfirmCommandActionButton command={CLEAR_COMMAND} args={{ key: policy.key }} label="Clear" confirmLabel={policy.kind === "base" ? "Clear and recalculate past deposits?" : "Clear rules?"} disabled={disabled} buttonVariant="ghost" showResultDialog={false} onStart={start} presentResult={complete} />;
}

export function TaxPolicyRules({ catalog }: { catalog: CurrentTaxCatalog }) {
  const { normalized, listQuery, refreshSingleSetting } = useGuildSettingsData();
  const queryClient = useQueryClient();
  const generation = useScopeGeneration();
  const [editing, setEditing] = useState<{ key: Policy["key"]; generation: number } | null>(null);
  const refresh = useCallback(async (key: string) => {
    const error = await refreshSingleSetting(key);
    void queryClient.invalidateQueries({ queryKey: [REQUIRED_TAX_RATES.endpoint.name] });
    return error;
  }, [refreshSingleSetting, queryClient]);
  const { showDialog } = useDialog();
  const [clearing, setClearing] = useState<string | null>(null);
  const [clearError, setClearError] = useState<string | null>(null);
  const [clearResult, setClearResult] = useState<{ key: string; result: CommandActionResult } | null>(null);
  const refreshCleared = useCallback((key: string) => {
    setClearing(key);
    setClearError(null);
    void refresh(key).then(setClearError).catch(() => setClearError("Unable to refresh cleared policy.")).finally(() => setClearing(null));
  }, [refresh]);
  const startClear = useCallback((key: string) => {
    setClearing(key);
    setClearResult(null);
  }, []);
  const finishClear = useCallback((key: string, result: CommandActionResult) => {
    setClearResult({ key, result });
    refreshCleared(key);
  }, [refreshCleared]);
  const retryClearReadback = useCallback(() => { if (clearResult) refreshCleared(clearResult.key); }, [clearResult, refreshCleared]);
  const { refetch: refetchList } = listQuery;
  const retry = useCallback(() => void refetchList(), [refetchList]);
  const openEditor = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const key = event.currentTarget.dataset.key as Policy["key"];
    setEditing({ key, generation });
  }, [generation]);
  const closeEditor = useCallback(() => setEditing(null), []);
  const byKey = useMemo(() => new Map(normalized.rows.map(row => [row.settingKey, row])), [normalized.rows]);
  if (listQuery.isPending) return <Loading variant="ripple" />;
  if (listQuery.error) return <div className="flex items-center justify-between gap-2 text-sm"><p role="alert">Unable to load policy settings.</p><Button size="sm" onClick={retry}>Retry</Button></div>;
  return <div className="divide-y divide-border">
    {clearError && <div className="flex items-center gap-2 py-1"><p role="alert" className="text-xs text-destructive">{clearError}</p><Button size="sm" variant="outline" onClick={retryClearReadback}>Retry readback</Button></div>}
    {TAX_SETTINGS.map(policy => {
      const row = byKey.get(policy.key);
      const readable = row && !row.value.unreadable;
      const raw = readable ? rawValue(row) : "";
      const activeEdit = editing?.key === policy.key && editing.generation === generation;
      const rules = policy.kind !== "base" ? parsePolicyRules(raw) : [];
      const editable = readable && row.flags.isAllowed && !listQuery.isFetching && clearing === null && !clearError;
      return <section key={policy.key} className="py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{policy.title}{row?.value.inherited && <span className="ml-2 text-xs font-normal text-muted-foreground">Inherited</span>}</h3>
          <div className="flex gap-1.5">
            {editable && !activeEdit && <Button size="sm" variant="outline" data-key={policy.key} onClick={openEditor}>{policy.edit}</Button>}
            {readable && row.flags.isAllowed && row.value.hasValue && !activeEdit && <ClearPolicyButton policy={policy} disabled={!editable} onStart={startClear} onResult={finishClear} />}
          </div>
        </div>
        {!readable ? <p className="mt-1 text-xs text-muted-foreground">Unavailable</p> : !activeEdit && (policy.kind === "base"
          ? <p className="mt-1 text-sm tabular-nums">{raw || "100/100 (default)"}</p>
          : rules.length ? <ol className="mt-1 divide-y divide-border/50">
              {rules.map((rule, index) => <li key={index} className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(7rem,1fr)] items-baseline gap-2 py-1 text-xs">
                <span className="text-muted-foreground tabular-nums">{index + 1}.</span><span className="break-all font-mono">{rule.filter}</span>
                <span className="font-medium break-words">{ruleLabel(rule, policy, catalog)}</span>
              </li>)}
            </ol> : <p className="mt-1 text-xs text-muted-foreground">No rules configured</p>)}
        {row && readable && !row.flags.isAllowed && <p className="mt-1 text-xs text-muted-foreground">{row.flags.availabilityReason || "Editing unavailable"}</p>}
        {clearResult?.key === policy.key && !activeEdit && <div className="mt-2"><RenderResponse jsonArr={clearResult.result.messages} result={clearResult.result} generation={generation} showDialog={showDialog} commandsDisabled /></div>}
        {row && activeEdit && <PolicyEditor row={row} policy={policy} catalog={catalog} onRefresh={refresh} onClose={closeEditor} />}
      </section>;
    })}
  </div>;
}
