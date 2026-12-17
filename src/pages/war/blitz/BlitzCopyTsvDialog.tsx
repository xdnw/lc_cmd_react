import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckIcon, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import {
  type BlitzAssignedWar,
  plannerNationRows,
  type BlitzMilitaryRules,
  type BlitzNationRow,
  type BlitzPlanResponse,
} from "./blitzApi";
import { buildBlitzSheetTsv } from "./blitzState";

type BlitzCopyTsvDialogProps = {
  open: boolean;
  response: BlitzPlanResponse | null;
  assignments: readonly BlitzAssignedWar[];
  rules: BlitzMilitaryRules | null;
  onOpenChange: (open: boolean) => void;
};

type AttackerAllianceOption = {
  allianceId: number;
  label: string;
  assignmentCount: number;
};

type CopyIssue = {
  tone: "success" | "error";
  message: string;
};

function attackerAllianceLabel(row: BlitzNationRow | undefined, allianceId: number): string {
  if (row?.allianceName) {
    return row.allianceName;
  }

  return allianceId > 0 ? `Alliance ${allianceId}` : "No Alliance";
}

function buildAttackerAllianceOptions(response: BlitzPlanResponse | null, assignments: readonly BlitzAssignedWar[]): AttackerAllianceOption[] {
  if (!response) {
    return [];
  }

  const nationById = new Map(plannerNationRows(response).map((row) => [row.nationId, row]));
  const optionByAllianceId = new Map<number, AttackerAllianceOption>();

  assignments.forEach((assignment) => {
    const declarer = nationById.get(assignment.declarerNationId);
    const allianceId = declarer?.allianceId ?? 0;
    const existing = optionByAllianceId.get(allianceId);
    if (existing) {
      optionByAllianceId.set(allianceId, { ...existing, assignmentCount: existing.assignmentCount + 1 });
      return;
    }

    optionByAllianceId.set(allianceId, {
      allianceId,
      label: attackerAllianceLabel(declarer, allianceId),
      assignmentCount: 1,
    });
  });

  return Array.from(optionByAllianceId.values()).sort((left, right) => {
    const labelCompare = left.label.localeCompare(right.label);
    return labelCompare !== 0 ? labelCompare : left.allianceId - right.allianceId;
  });
}

function issueClassName(issue: CopyIssue | null): string {
  if (!issue) {
    return "text-muted-foreground";
  }

  if (issue.tone === "success") {
    return "text-emerald-700 dark:text-emerald-300";
  }

  if (issue.tone === "error") {
    return "text-destructive";
  }

  return "text-muted-foreground";
}

export function BlitzCopyTsvDialog({ open, response, assignments, rules, onOpenChange }: BlitzCopyTsvDialogProps) {
  const allianceOptions = useMemo(() => buildAttackerAllianceOptions(response, assignments), [response, assignments]);
  const [selectedAllianceIds, setSelectedAllianceIds] = useState<Set<number>>(new Set());
  const [includeWarType, setIncludeWarType] = useState(true);
  const [includeInitialAttacks, setIncludeInitialAttacks] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyIssue, setCopyIssue] = useState<CopyIssue | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setSelectedAllianceIds(new Set(allianceOptions.map((option) => option.allianceId)));
    setIncludeWarType(true);
    setIncludeInitialAttacks(false);
    setCopied(false);
    setCopyIssue(null);
  }, [allianceOptions, open]);

  const selectedAllianceIdList = useMemo(
    () => Array.from(selectedAllianceIds).sort((left, right) => left - right),
    [selectedAllianceIds],
  );
  const nationById = useMemo(() => new Map(plannerNationRows(response).map((row) => [row.nationId, row])), [response]);
  const includedAssignmentCount = useMemo(() => {
    if (!response) {
      return 0;
    }

    return assignments.filter((assignment) => selectedAllianceIds.has(nationById.get(assignment.declarerNationId)?.allianceId ?? 0)).length;
  }, [assignments, nationById, response, selectedAllianceIds]);
  const hasInitialAttackData = useMemo(
    () => assignments.some((assignment) => Number.isFinite(assignment.initialAttackTypeOrdinal) && assignment.initialAttackTypeOrdinal >= 0),
    [assignments],
  );
  const { previewText, previewIssue } = useMemo(() => {
    try {
      return { previewText: buildBlitzSheetTsv(response, rules, {
        attackerAllianceIds: selectedAllianceIdList,
        includeWarType,
        includeInitialAttacks: hasInitialAttackData && includeInitialAttacks,
      }, assignments), previewIssue: null };
    } catch (error) {
      return { previewText: "", previewIssue: error instanceof Error ? error.message : String(error) };
    }
  }, [assignments, hasInitialAttackData, includeInitialAttacks, includeWarType, response, rules, selectedAllianceIdList]);

  const totalAssignmentCount = assignments.length;

  const clearCopyState = useCallback(() => {
    setCopied(false);
    setCopyIssue(null);
  }, []);

  const handleAllianceToggle = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const allianceId = Number(event.currentTarget.value);
    const checked = event.currentTarget.checked;
    clearCopyState();
    setSelectedAllianceIds((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(allianceId);
      } else {
        next.delete(allianceId);
      }
      return next;
    });
  }, [clearCopyState]);

  const handleSelectAll = useCallback(() => {
    clearCopyState();
    setSelectedAllianceIds(new Set(allianceOptions.map((option) => option.allianceId)));
  }, [allianceOptions, clearCopyState]);

  const handleClearAll = useCallback(() => {
    clearCopyState();
    setSelectedAllianceIds(new Set());
  }, [clearCopyState]);

  const handleIncludeWarTypeChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    clearCopyState();
    setIncludeWarType(event.currentTarget.checked);
  }, [clearCopyState]);
  const handleIncludeInitialAttacksChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    clearCopyState();
    setIncludeInitialAttacks(event.currentTarget.checked);
  }, [clearCopyState]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(previewText);
      setCopied(true);
      setCopyIssue({ tone: "success", message: "Copied" });
    } catch (error) {
      setCopied(false);
      setCopyIssue({ tone: "error", message: error instanceof Error ? error.message : String(error) });
    }
  }, [previewText]);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      setCopied(false);
      setCopyIssue(null);
    }

    onOpenChange(nextOpen);
  }, [onOpenChange]);

  const hasSelectedAlliance = selectedAllianceIds.size > 0;
  const previewSummary = `${includedAssignmentCount}/${totalAssignmentCount} wars`;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl gap-2 p-2.5 sm:max-h-[85vh]">
        <DialogHeader className="space-y-1 pr-10 text-left">
          <DialogTitle className="text-left text-base font-semibold tracking-tight">Copy TSV</DialogTitle>
        </DialogHeader>

        <div className="space-y-2 overflow-y-auto pr-0.5">
          <section className="space-y-2 rounded-sm border border-border/70 bg-background/70 px-2 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Attacker alliances</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={handleSelectAll} disabled={allianceOptions.length === selectedAllianceIds.size}>All</Button>
                <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={handleClearAll} disabled={selectedAllianceIds.size === 0}>None</Button>
              </div>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {allianceOptions.map((option) => (
                <label key={option.allianceId} className="flex min-w-0 items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
                  <Input
                    type="checkbox"
                    value={option.allianceId}
                    checked={selectedAllianceIds.has(option.allianceId)}
                    onChange={handleAllianceToggle}
                  />
                  <span className="min-w-0 flex-1 truncate" title={option.label}>{option.label}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{option.assignmentCount}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="space-y-2 rounded-sm border border-border/70 bg-background/70 px-2 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Options</div>
            <div className="flex flex-wrap gap-2">
              <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
                <Input type="checkbox" checked={includeWarType} onChange={handleIncludeWarTypeChange} />
                War type
              </label>
              <label
                className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm"
                title={hasInitialAttackData ? undefined : "The planner response does not include initial attacks."}
              >
                <Input type="checkbox" checked={includeInitialAttacks && hasInitialAttackData} onChange={handleIncludeInitialAttacksChange} disabled={!hasInitialAttackData} />
                {hasInitialAttackData ? "Initial attacks" : "Initial attacks unavailable"}
              </label>
            </div>
          </section>

          <section className="space-y-1.5 rounded-sm border border-border/70 bg-muted/10 px-2 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 text-[11px]">
                <span className={previewIssue ? "text-destructive" : issueClassName(copyIssue)}>{previewIssue ?? copyIssue?.message ?? previewSummary}</span>
              </div>
              <Button type="button" size="sm" className="h-7 shrink-0 px-3 text-[11px]" onClick={handleCopy} disabled={!hasSelectedAlliance || !previewText || Boolean(previewIssue)}>
                {copied ? <CheckIcon className="h-3.5 w-3.5 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <Textarea
              value={previewText}
              readOnly
              className="min-h-40 resize-y rounded-sm px-2 py-1.5 font-mono text-[11px] leading-4"
              aria-label="Blitz TSV preview"
            />
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
