import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { ChevronDown } from "lucide-react";
import CommandDialogButton from "@/components/cmd/CommandDialogButton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/components/api/SessionContext";
import { RenderResponse, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { TABLE, REQUIRED_TAX_RATES } from "@/lib/endpoints";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import { usePermission } from "@/utils/PermUtil";
import { CURRENT_MEMBER_COLUMNS, currentBracketLabel, type CurrentTaxMember } from "./currentTaxBrackets";
import type { CurrentTaxCatalog } from "./TaxBracketActions";
import { buildEntitySelection } from "./taxExpensesState";
import { validTaxRate, validRatePair, validPolicyMembers, currentInternalRate, bracketAssignmentFailures, type Rate } from "./taxPolicy";

const CREDIT = ["nation", "set", "taxinternal"] as const;
const AUTO_BRACKET = ["tax", "setnationbracketauto"] as const;
const AUTO_CREDIT = ["nation", "set", "taxinternalauto"] as const;
type Mode = "credit" | "auto";
type Rule = "bracket" | "credit";

export function TaxRateFields({ rate, onChange, disabled, minimum = -1 }: {
  rate: Rate; onChange: (rate: Rate) => void; disabled?: boolean; minimum?: number;
}) {
  const changeMoney = useCallback((event: ChangeEvent<HTMLInputElement>) => onChange({ ...rate, money: event.target.value }), [onChange, rate]);
  const changeResources = useCallback((event: ChangeEvent<HTMLInputElement>) => onChange({ ...rate, resources: event.target.value }), [onChange, rate]);
  return <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
    <label className="space-y-1 text-xs font-medium">
      <span>Money rate</span>
      <div className="flex items-center gap-1">
        <Input aria-label="Money rate" type="number" min={minimum} max={100} step={1}
          value={rate.money} onChange={changeMoney}
          aria-invalid={rate.money !== "" && !validTaxRate(rate.money, minimum)} disabled={disabled} className="w-20" />
        <span>%</span>
      </div>
    </label>
    <label className="space-y-1 text-xs font-medium">
      <span>Resource rate</span>
      <div className="flex items-center gap-1">
        <Input aria-label="Resource rate" type="number" min={minimum} max={100} step={1}
          value={rate.resources} onChange={changeResources}
          aria-invalid={rate.resources !== "" && !validTaxRate(rate.resources, minimum)} disabled={disabled} className="w-20" />
        <span>%</span>
      </div>
    </label>
    {minimum === -1 && <span className="pb-1 text-xs text-muted-foreground">−1 = alliance default</span>}
  </div>;
}

function memberSignature(members: readonly (CurrentTaxMember | null)[]) {
  return JSON.stringify(members.map(member => member && [member.id, member.allianceId, member.position, member.taxId]));
}

type MemberActionProps = {
  members: readonly (CurrentTaxMember | null)[]; catalog: CurrentTaxCatalog; disabled?: boolean;
};

export function TaxPolicyMemberButton(props: MemberActionProps & { mode: Mode }) {
  return <TaxPolicyMemberControl {...props} />;
}

// Keep the frequent bracket change directly beside this menu in the checked
// action band. The menu opens the same reviewed dialogs as single-member actions.
export function SelectedTaxMemberActions(props: MemberActionProps & { receivers: string }) {
  return <TaxPolicyMemberControl {...props} />;
}

function TaxPolicyMemberControl({ members, catalog, disabled, ...action }: MemberActionProps &
  ({ mode: Mode } | { receivers: string })) {
  const generation = useScopeGeneration();
  const [review, setReview] = useState<{ generation: number; members: readonly (CurrentTaxMember | null)[]; mode: Mode } | null>(null);
  const [pending, setPending] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuOpeningReview = useRef(false);
  const mode = "mode" in action ? action.mode : undefined;
  const open = review?.generation === generation;
  const unavailable = Boolean(disabled) || members.length === 0;
  const openReview = useCallback((chosen: Mode) => {
    if (!unavailable && !isScopeTransitioning()) {
      setReview({ generation: getScopeGeneration(), members: [...members], mode: chosen });
      setPending(false);
    }
  }, [unavailable, members]);
  const handleOpenChange = useCallback((next: boolean) => {
    if (next && mode) openReview(mode);
    else if (!next && !pending) setReview(null);
  }, [mode, openReview, pending]);
  const title = (review?.mode ?? mode) === "auto" ? "Apply tax rules" : "Change deposit credit";
  return <Dialog open={open} onOpenChange={handleOpenChange}>
    {"mode" in action ? <DialogTrigger asChild><Button variant="outline" size="sm" disabled={unavailable}>{title}</Button></DialogTrigger> :
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={menuTrigger} variant="outline" size="sm" disabled={!members.length} aria-label="More member actions">
            Actions <ChevronDown className="size-3" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={event => {
          if (menuOpeningReview.current) {
            event.preventDefault();
            menuOpeningReview.current = false;
          }
        }}>
          <DropdownMenuItem disabled={unavailable} onSelect={() => { menuOpeningReview.current = true; openReview("credit"); }}>Change deposit credit</DropdownMenuItem>
          <DropdownMenuItem disabled={unavailable} onSelect={() => { menuOpeningReview.current = true; openReview("auto"); }}>Apply tax rules</DropdownMenuItem>
          <DropdownMenuItem asChild>
            <CommandDialogButton title="Grant Cost" commandPath={["grant", "cost"]}
              initialValues={{ receivers: action.receivers }} variant="ghost" size="sm" className="w-full justify-start" disabled={!members.length}>
              Grant cost
            </CommandDialogButton>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    <DialogContent className="max-w-xl max-h-[90vh] overflow-auto" aria-describedby={undefined}
      onCloseAutoFocus={mode ? undefined : event => {
        event.preventDefault();
        menuTrigger.current?.focus();
      }}>
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      {open && review && <MemberPolicyReview mode={review.mode} members={review.members} currentMembers={members} catalog={catalog}
        stale={Boolean(disabled) || memberSignature(review.members) !== memberSignature(members)}
        generation={review.generation} onPendingChange={setPending} />}
    </DialogContent>
  </Dialog>;
}

function TaxInfo({ nationId }: { nationId: number }) {
  const { showDialog } = useDialog();
  const read = useCommandExecution({ command: "tax info", values: { nation: String(nationId) } });
  const rate = !read.isPending && read.latestResult && (read.latestResult.status === "output" || read.latestResult.status === "success")
    ? currentInternalRate(read.messages) : null;
  return <div>
    <Button size="sm" variant="ghost" disabled={read.isPending} onClick={read.run}>Current tax info</Button>
    {rate !== null ? <p className="mt-1 text-sm font-medium tabular-nums">Internal tax rate: {rate}</p> :
      (read.messages.length > 0 || read.isPending || read.latestResult) && <RenderResponse jsonArr={read.messages} result={read.latestResult}
        pending={read.isPending} generation={read.generation} showDialog={showDialog} commandsDisabled />}
  </div>;
}

function MemberPolicyReview({ mode, members, currentMembers, catalog, stale, generation, onPendingChange }: {
  mode: Mode; members: readonly (CurrentTaxMember | null)[]; currentMembers: readonly (CurrentTaxMember | null)[]; catalog: CurrentTaxCatalog;
  stale: boolean; generation: number; onPendingChange: (pending: boolean) => void;
}) {
  const [rate, setRate] = useState<Rate>({ money: "", resources: "" });
  const [rule, setRule] = useState<Rule>("bracket");
  const [ping, setPing] = useState(false);
  const [infoNation, setInfoNation] = useState<number | null>(null);
  const [started, setStarted] = useState(false);
  const submitted = useRef(false);
  const queryClient = useQueryClient();
  const { scopePending, scopeUnavailable } = useSession();
  const { showDialog } = useDialog();
  const path = mode === "credit" ? CREDIT : rule === "bracket" ? AUTO_BRACKET : AUTO_CREDIT;
  const permission = usePermission([...path], { showDialogOnError: false });
  const valid = validPolicyMembers(members, catalog.allianceIds, mode === "credit");
  const reviewed = members.filter((member): member is CurrentTaxMember => member !== null);
  const values: Record<string, string> = { nations: buildEntitySelection(reviewed.map(member => member.id)) };
  if (mode === "credit") values.taxRate = `${rate.money}/${rate.resources}`;
  if (mode === "auto" && ping) values.ping = "true";
  const refresh = useCallback(() => {
    // A single backend error can follow writes to earlier nations. Never assume a
    // failed response is atomic. Keep the historical report separate from current state.
    void queryClient.invalidateQueries({ predicate: query => {
      const [endpoint, args] = query.queryKey as [string, { type?: string; columns?: string[] } | undefined];
      return endpoint === REQUIRED_TAX_RATES.endpoint.name || endpoint === TABLE.endpoint.name &&
        (args?.type === "TaxBracket" || args?.type === "DBNation" && args.columns?.includes(CURRENT_MEMBER_COLUMNS[0]) === true);
    } });
  }, [queryClient]);
  const execute = useCommandExecution({ command: path.join(" "), values,
    onStart: () => { submitted.current = true; setStarted(true); onPendingChange(true); },
    onComplete: () => { onPendingChange(false); refresh(); },
  });
  const canSubmit = valid && !stale && !started && !scopePending && !scopeUnavailable &&
    permission.permission?.success === true && (mode !== "credit" || validRatePair(rate));
  const { run: runMutation } = execute;
  const submit = useCallback(() => {
    if (!canSubmit || submitted.current || generation !== getScopeGeneration() || isScopeTransitioning()) return;
    runMutation();
  }, [canSubmit, generation, runMutation]);
  const chooseBracket = useCallback(() => setRule("bracket"), []);
  const chooseCredit = useCallback(() => setRule("credit"), []);
  const changePing = useCallback((event: ChangeEvent<HTMLInputElement>) => setPing(event.target.checked), []);
  const changeInfoNation = useCallback((event: ChangeEvent<HTMLSelectElement>) => setInfoNation(Number(event.target.value)), []);
  const currentById = new Map(currentMembers.filter((member): member is CurrentTaxMember => member !== null).map(member => [member.id, member]));
  const failedBrackets = mode === "auto" && rule === "bracket" ? bracketAssignmentFailures(execute.messages, reviewed) : [];
  const label = mode === "credit" ? "Save credit rate" : rule === "bracket" ? "Apply bracket rules" : "Apply credit rules";
  return <div className="space-y-3">
    <div>
      <div className="mb-1 flex justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span>{members.length} {members.length === 1 ? "nation" : "nations"}</span><span>Current bracket</span>
      </div>
      <ul className="max-h-48 divide-y divide-border/60 overflow-y-auto border-y border-border/60">
        {reviewed.map(member => <li key={member.id} className="flex items-baseline justify-between gap-2 py-1.5 text-sm">
          <span className="min-w-0 break-words">{member.name}<span className="ml-1 text-xs text-muted-foreground">{catalog.alliances.get(member.allianceId)}</span></span>
          <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">{currentBracketLabel(started ? currentById.get(member.id) ?? null : member, catalog.byId)}</span>
        </li>)}
      </ul>
    </div>
    {!valid && <p role="alert" className="text-sm text-destructive">{mode === "credit" ? "Every selected nation must be a current member of a registered alliance." : "Every selected nation must belong to a registered alliance."}</p>}
    {!started && stale && <p role="alert" className="text-sm text-destructive">Current selection or membership changed. Close and review again.</p>}
    {mode === "credit" ? <>
      <TaxRateFields rate={rate} onChange={setRate} disabled={started} />
      <p className="text-xs text-muted-foreground">Taxes above these rates count toward members’ deposits.</p>
    </> : <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-1.5"><input type="radio" name="tax-rule-kind" checked={rule === "bracket"} disabled={started} onChange={chooseBracket} /> In-game brackets</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="tax-rule-kind" checked={rule === "credit"} disabled={started} onChange={chooseCredit} /> Deposit credit</label>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ping} disabled={started} onChange={changePing} /> Ping members</label>
    </>}
    {!started && permission.error && <p role="alert" className="text-sm text-destructive">{permission.error}</p>}
    {!started && permission.permission?.success === false && <p role="alert" className="text-sm text-destructive">You do not have permission to {mode === "credit" ? "change credit rates" : "apply these rules"}.</p>}
    {!started ? <Button size="sm" disabled={!canSubmit} onClick={submit}>{label}</Button> : <>
      {failedBrackets.length > 0 && <p role="alert" className="text-sm text-destructive">Bracket change failed for {failedBrackets.join(", ")}.</p>}
      <RenderResponse jsonArr={execute.messages} result={execute.latestResult} pending={execute.isPending} generation={execute.generation} showDialog={showDialog} commandsDisabled />
    </>}
    {(mode === "credit" || rule === "credit") && valid && !execute.isPending && <div className="border-t border-border/60 pt-2">
      {reviewed.length > 1 && <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>Tax info for</span>
        <select aria-label="Tax info nation" className="h-7 min-w-0 max-w-full rounded-sm border border-input bg-background px-2 text-sm text-foreground"
          value={infoNation ?? reviewed[0].id} onChange={changeInfoNation}>
          {reviewed.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
      </label>}
      <TaxInfo key={`${infoNation ?? reviewed[0].id}:${started}`} nationId={infoNation ?? reviewed[0].id} />
    </div>}
  </div>;
}
