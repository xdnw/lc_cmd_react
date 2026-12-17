import React, { createContext, useContext } from "react";
import { Crosshair, History } from "lucide-react";

import Color from "@/components/renderer/Color";
import { clamp } from "@/lib/utils";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";

import { BlitzOpeningEditorButton } from "./BlitzOpeningEditor";
import { unitPercentStyle } from "./blitzNationStyles";
import { BLITZ_COMPACT_TABLE_UNITS, blitzUnitByName } from "./blitzMilitaryUnits";

export const BlitzRosterFocusContext = createContext<{ nationId: number | null; mode: "opponents" | "replay"; onFocus: (id: number) => void } | null>(null);

function FocusNationButton({ nationId, label }: { nationId: number; label: string }) {
  const focus = useContext(BlitzRosterFocusContext);
  if (!focus) return null;
  const replay = focus.mode === "replay";
  const active = focus.nationId === nationId;
  const Icon = replay ? History : Crosshair;
  const buttonLabel = replay ? `Inspect actions for ${label}` : `${active ? "Clear focus on" : "Focus opponents of"} ${label}`;
  return <button type="button" aria-label={buttonLabel} title={replay ? "Inspect nation actions and wars" : "Show assigned and eligible opponents"}
    aria-pressed={replay ? undefined : active} onClick={() => focus.onFocus(nationId)}
    className={`shrink-0 inline-flex items-center justify-center size-5 pointer-coarse:size-7 rounded hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring ${active ? "text-primary" : "text-muted-foreground"}`}><Icon className="size-3.5" /></button>;
}

const NATION_URL_BASE = "https://politicsandwar.com/nation/id=";

function unitPercentCell(value: JSONValue, toneIndex: number) {
  const numericValue = Number(value);
  const text = Number.isFinite(numericValue) ? `${numericValue}%` : "0%";
  return {
    view: {
      kind: "custom" as const,
      rendererKey: "blitz-unit-percent",
      props: {
        text,
        value: Number.isFinite(numericValue) ? numericValue : 0,
        toneIndex,
      },
    },
    sortValue: Number.isFinite(numericValue) ? numericValue : 0,
    exportText: text,
    filterText: text,
  };
}

export const NATION_COLUMNS: ConfigColumns[] = [
  {
    title: "Nation",
    index: 0,
    sortable: true,
    draggable: true,
    width: 150,
    pinIdentity: true,
    customCellRenderers: {
      "blitz-nation-link": (props) => {
        const nationId = Number(props.nationId);
        const edited = Boolean(props.activityEdited || props.infraEdited || props.militaryEdited || props.techEdited);
        const titleParts = [
          props.activityEdited ? "activity override" : "",
          props.infraEdited ? "infra override" : "",
          props.militaryEdited ? "military override" : "",
          props.techEdited ? "project/research override" : "",
        ].filter(Boolean);
        const opponents = String(props.opponents ?? "");
        const title = [titleParts.join(", "), opponents].filter(Boolean).join("\n");
        const military = Array.isArray(props.military) ? props.military : [];
        const mobileMilitaryLabel = BLITZ_COMPACT_TABLE_UNITS.map((unit,index) => `${unit.label} ${Number(military[index]) || 0}%`).join(", ");
        return (
          <div className="flex min-w-0 flex-col">
            <div className="flex min-w-0 items-center justify-between gap-0.5">
              <a
                href={`${NATION_URL_BASE}${nationId}`}
                target="_blank"
                rel="noreferrer"
                className="block min-w-0 truncate font-medium text-primary underline-offset-2 hover:underline"
                title={title || undefined}
              >
                {String(props.label)}{edited ? <span aria-label={titleParts.join(", ")}> *</span> : null}
              </a>
              <div className="flex shrink-0 items-center">
                <FocusNationButton nationId={nationId} label={String(props.label)} />
                <BlitzOpeningEditorButton nationId={nationId} label={String(props.label)}/>
              </div>
            </div>
            <span className="sm:hidden flex min-w-0 items-center gap-0.5 text-[9px] leading-tight tabular-nums text-muted-foreground" aria-label={mobileMilitaryLabel} title={mobileMilitaryLabel}>
              {BLITZ_COMPACT_TABLE_UNITS.map((unit,index) => <span key={unit.ordinal} className="inline-flex items-center gap-px"><span aria-hidden="true">{unit.emoji}</span>{Number(military[index]) || 0}%</span>)}
            </span>
          </div>
        );
      },
      "blitz-unit-percent": (props) => {
        const value = clamp(Number(props.value), 0, 100);
        return (
          <span className="inline-flex min-w-9 justify-center rounded-sm px-1 pt-0 pb-[2px] text-[10px] font-medium tabular-nums relative" style={unitPercentStyle(value)}>
            {String(props.text)}
            <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] rounded bg-muted-foreground/15"><span className="block h-full rounded" style={{width:`${value}%`,backgroundColor:`hsl(${Math.round(value*1.2)}, 65%, 45%)`}}/></span>
          </span>
        );
      },
      "blitz-flagged-value": (props) => (
        <span title={props.edited ? String(props.title ?? "Edited override") : undefined}>
          {String(props.text)}{props.edited ? <span aria-label={String(props.title ?? "Edited override")}> *</span> : null}
        </span>
      ),
      "blitz-color": (props) => (
        <Color colorId={Number(props.colorOrdinal)} beigeTurns={Number(props.beigeTurns) || undefined} />
      ),
    },
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-nation-link",
        props: {
          label: String(value),
          nationId: Number(context.row[9]),
          activityEdited: Boolean(context.row[12]),
          infraEdited: Boolean(context.row[13]),
          militaryEdited: Boolean(context.row[14]),
          techEdited: Boolean(context.row[15]),
          opponents: String(context.row[16] ?? ""),
          military: context.row.slice(3,7),
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  ...(["offensive", "defensive"] as const).map((direction): ConfigColumns => {
    const offensive = direction === "offensive";
    return {
      title: offensive ? "Off" : "Def",
      headerTitle: offensive ? "Offensive slots" : "Defensive slots",
      index: offensive ? 8 : 27,
      sortable: true, draggable: true, width: 48,
      headerCellClassName: "text-center", cellClassName: "text-center",
      customCellRenderers: {
        "blitz-slot-lane": (props) => {
          const existing = Number(props.existing), planned = Number(props.planned), cap = Number(props.cap);
          const total = existing + planned;
          const replay = Boolean(props.replay), vm = Number(props.vm);
          const label = replay ? `${total} represented ${direction} wars` : `${existing} existing + ${planned} opening of ${cap} ${direction} slots`;
          if (vm > 0 && !replay) return <span title={`Vacation mode: ${vm} turns. ${label}`} className="text-muted-foreground">VM</span>;
          return <div className="flex flex-col items-center justify-center leading-none gap-0.5 tabular-nums" title={label} aria-label={label}>
            <span className={total > cap && !replay ? "text-destructive" : ""}>{replay ? total : `${total}/${cap}`}</span>
            {!replay && <span className="flex w-full max-w-9 h-[3px] overflow-hidden rounded bg-muted-foreground/15" aria-hidden="true">
              <span className="bg-muted-foreground/70" style={{ width: `${cap > 0 ? Math.min(100, 100 * existing / cap) : 0}%` }} />
              <span className="bg-sky-500" style={{ width: `${cap > 0 ? Math.min(100, 100 * planned / cap) : 0}%` }} />
            </span>}
          </div>;
        },
      },
      cell: (value, context) => {
        const existing = Number(context.row[offensive ? 19 : 22]), planned = Number(context.row[offensive ? 20 : 23]);
        const cap = Number(context.row[offensive ? 21 : 24]), replay = Boolean(context.row[26]);
        const label = replay ? String(value) : `${value}/${cap}`;
        return {
          view: { kind: "custom", rendererKey: "blitz-slot-lane", props: { existing, planned, cap, replay, vm: Number(context.row[25]) } },
          sortValue: Number(value), filterText: label, exportText: label,
        };
      },
    };
  }),
  { title: "🏙️", headerTitle: "Cities", index: 1, sortable: true, draggable: true, type: "number", width: 42, headerCellClassName: "text-center", cellClassName: "text-center" },
  {
    title: "🎨",
    headerTitle: "Color",
    index: 17,
    sortable: true,
    draggable: true,
    width: 32,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-color",
        props: {
          colorOrdinal: Number(value),
          beigeTurns: Number(context.row[18] ?? 0),
        },
      },
      sortValue: Number(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  {
    title: "🏗️",
    headerTitle: "Average infrastructure",
    index: 2,
    sortable: true,
    draggable: true,
    width: 54,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-flagged-value",
        props: {
          text: String(value),
          edited: Boolean(context.row[13]),
          title: "Average infra override",
        },
      },
      sortValue: Number(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
  ...BLITZ_COMPACT_TABLE_UNITS.map((unit, index) => ({
    title: unit.emoji,
    headerTitle: `${unit.label} percentage`,
    index: 3 + index,
    sortable: true,
    draggable: true,
    type: "number" as const,
    width: 50,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value: JSONValue) => unitPercentCell(value, index),
  })),
  {
    title: `${blitzUnitByName("MISSILE")?.emoji ?? "🚀"}|${blitzUnitByName("NUKE")?.emoji ?? "☢️"}`,
    headerTitle: "Missiles | Nukes",
    index: 7,
    sortable: true,
    draggable: true,
    width: 58,
    headerCellClassName: "text-center",
    cellClassName: "text-center",
    cell: (value, context) => ({
      view: {
        kind: "custom",
        rendererKey: "blitz-flagged-value",
        props: {
          text: String(value),
          edited: Boolean(context.row[14]),
          title: "Military override",
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
];
