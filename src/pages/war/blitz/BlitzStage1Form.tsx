import React from "react";

import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CM, getTypeBreakdown } from "@/utils/Command";

const NATION_SET_BREAKDOWN = getTypeBreakdown(CM, "Set<DBNation>");

export type BlitzStage1FormProps = {
  open: boolean;
  attackersDraft: string;
  defendersDraft: string;
  includeExistingWars: boolean;
  loading: boolean;
  busy: boolean;
  onToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => void;
  onSelectorChange: (key: string, value: string) => void;
  onSelectorBlur: (field: "attackers" | "defenders") => (event: React.FocusEvent<HTMLDivElement>) => void;
  onIncludeExistingWarsChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onBuildTables: () => void;
};

export function BlitzStage1Form(props: BlitzStage1FormProps) {
  return (
    <details
      className="rounded-sm border border-border/70 bg-background p-2.5"
      open={props.open}
      onToggle={props.onToggle}
    >
      <summary className="cursor-pointer text-sm font-semibold">Stage 1: Sides</summary>
      <div className="mt-2.5 space-y-2.5">
        <div className="grid gap-2.5 lg:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Attackers Expression</Label>
            <div onBlurCapture={props.onSelectorBlur("attackers")}>
              <ArgInput argName="attackers" breakdown={NATION_SET_BREAKDOWN} initialValue={props.attackersDraft} setOutputValue={props.onSelectorChange} forceMountAll />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Defenders Expression</Label>
            <div onBlurCapture={props.onSelectorBlur("defenders")}>
              <ArgInput argName="defenders" breakdown={NATION_SET_BREAKDOWN} initialValue={props.defendersDraft} setOutputValue={props.onSelectorChange} forceMountAll />
            </div>
          </div>
        </div>
        <div className="rounded-sm border border-sky-300/80 bg-sky-50/85 px-2 py-1.5 text-xs text-sky-900 dark:border-sky-700/70 dark:bg-sky-950/35 dark:text-sky-100">
          Note: selectors support expressions (example: Rose,#ismember,#vm_turns=0) and Google Sheet URLs.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-sm border border-border/70 px-2 py-1 text-sm">
            <Input type="checkbox" checked={props.includeExistingWars} onChange={props.onIncludeExistingWarsChange} />
            Include existing wars
          </label>
          <Button size="sm" onClick={props.onBuildTables} disabled={props.busy}>
            {props.loading ? "Building..." : "Build tables"}
          </Button>
        </div>
      </div>
    </details>
  );
}
