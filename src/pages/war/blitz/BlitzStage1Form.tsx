import React from "react";

import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CM, getTypeBreakdown } from "@/utils/Command";
import type { BlitzNationRow } from "./blitzApi";

const NATION_SET_BREAKDOWN = getTypeBreakdown(CM, "Set<DBNation>");

export type BlitzStage1FormProps = {
  open: boolean;
  builtSides?: { attackers: readonly BlitzNationRow[]; defenders: readonly BlitzNationRow[] };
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

function allianceSummary(rows: readonly BlitzNationRow[]) {
  const groups = new Map<string, number>();
  for (const nation of rows) {
    const name = nation.allianceName || (nation.allianceId ? `Alliance ${nation.allianceId}` : "Unaffiliated");
    groups.set(name, (groups.get(name) ?? 0)+1);
  }
  const names = [...groups].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
  return { brief: names.length ? `${names[0]}${names.length > 1 ? ` +${names.length-1}` : ""}` : "No nations", title: names.join(", ") };
}

export function BlitzStage1Form(props: BlitzStage1FormProps) {
  const sides = React.useMemo(() => props.builtSides ? {
    attackers: allianceSummary(props.builtSides.attackers),
    defenders: allianceSummary(props.builtSides.defenders),
  } : null, [props.builtSides?.attackers, props.builtSides?.defenders]);
  return (
    <details
      className="rounded-sm border border-border/70 bg-background p-2.5"
      open={props.open}
      onToggle={props.onToggle}
    >
      <summary className="cursor-pointer text-sm font-semibold">
        Sides{!props.open && sides && <span className="ml-2 font-normal text-xs text-muted-foreground" title={`${sides.attackers.title} vs ${sides.defenders.title}`}>{sides.attackers.brief} vs {sides.defenders.brief}</span>}
      </summary>
      <div className="mt-2.5 space-y-2.5">
        <div className="grid gap-2.5 lg:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Attackers</Label>
            <div onBlurCapture={props.onSelectorBlur("attackers")}>
              <ArgInput argName="attackers" breakdown={NATION_SET_BREAKDOWN} initialValue={props.attackersDraft} setOutputValue={props.onSelectorChange} forceMountAll />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Defenders</Label>
            <div onBlurCapture={props.onSelectorBlur("defenders")}>
              <ArgInput argName="defenders" breakdown={NATION_SET_BREAKDOWN} initialValue={props.defendersDraft} setOutputValue={props.onSelectorChange} forceMountAll />
            </div>
          </div>
        </div>
        <span className="text-xs text-muted-foreground">Nation selectors or Google Sheet URLs</span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs">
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
