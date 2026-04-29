import React from "react";

import Color from "@/components/renderer/Color";
import { clamp } from "@/lib/utils";
import type { JSONValue } from "@/lib/internaltypes";
import type { ConfigColumns } from "@/pages/custom_table/DataTable";

import { unitPercentStyle } from "./blitzNationStyles";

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
    width: 132,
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
        return (
          <a
            href={`${NATION_URL_BASE}${nationId}`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary underline-offset-2 hover:underline"
            title={title || undefined}
          >
            {String(props.label)}{edited ? <span aria-label={titleParts.join(", ")}> *</span> : null}
          </a>
        );
      },
      "blitz-unit-percent": (props) => {
        const value = clamp(Number(props.value), 0, 100);
        return (
          <span className="inline-flex min-w-9 justify-center rounded-sm border px-1 py-0 text-[10px] font-semibold" style={unitPercentStyle(value)}>
            {String(props.text)}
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
        },
      },
      sortValue: String(value),
      filterText: String(value),
      exportText: String(value),
    }),
  },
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
  { title: "💂", headerTitle: "Soldier percentage", index: 3, sortable: true, draggable: true, type: "number", width: 50, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 0) },
  { title: "⚙️", headerTitle: "Tank percentage", index: 4, sortable: true, draggable: true, type: "number", width: 50, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 1) },
  { title: "✈️", headerTitle: "Aircraft percentage", index: 5, sortable: true, draggable: true, type: "number", width: 50, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 2) },
  { title: "🚢", headerTitle: "Ship percentage", index: 6, sortable: true, draggable: true, type: "number", width: 50, headerCellClassName: "text-center", cellClassName: "text-center", cell: (value) => unitPercentCell(value, 3) },
  {
    title: "🚀|☢️",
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
  { title: "⚔️|🛡️", headerTitle: "Offensive slots | defensive slots", index: 8, sortable: true, draggable: true, width: 62, headerCellClassName: "text-center", cellClassName: "text-center" },
];
