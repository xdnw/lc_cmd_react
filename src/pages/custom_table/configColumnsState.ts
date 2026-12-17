import { useState } from "react";
import type { ConfigColumns } from "./DataTable";
import { getStableConfigColumnId } from "./tableCore";

export function areConfigColumnsEquivalent(left: readonly ConfigColumns[], right: readonly ConfigColumns[]): boolean {
  if (left === right) {
    return true;
  }

  if (left.length !== right.length) {
    return false;
  }

  return left.every((column, index) => {
    const other = right[index];
    return getStableConfigColumnId(column) === getStableConfigColumnId(other)
      && column.title === other.title
      && column.headerTitle === other.headerTitle
      && column.index === other.index
      && column.key === other.key
      && column.source === other.source
      && column.type === other.type
      && column.width === other.width
      && column.narrowWidth === other.narrowWidth
      && column.narrowTitle === other.narrowTitle
      && column.sortable === other.sortable
      && column.editable === other.editable
      && column.draggable === other.draggable
      && column.exportable === other.exportable
      && column.align === other.align
      && column.pinIdentity === other.pinIdentity
      && column.onCellAction === other.onCellAction
      && column.cellClassName === other.cellClassName
      && column.headerCellClassName === other.headerCellClassName
      && column.cell === other.cell
      && column.customCellRenderers === other.customCellRenderers;
  });
}

// Source configuration and locally customized view are distinct. A new ordered
// projection (including aliases) wins; a refresh of the same projection carries
// compatible local visibility/order/title choices onto the new column definitions.
export function sameSourceConfiguration(left: readonly ConfigColumns[], right: readonly ConfigColumns[]): boolean {
  return left.length === right.length && left.every((column, i) => {
    const other = right[i];
    return getStableConfigColumnId(column) === getStableConfigColumnId(other)
      && column.index === other.index && column.title === other.title;
  });
}

export function useConfigColumnsState(source: ConfigColumns[], generation?: number) {
  const [previous, setPrevious] = useState({ source, generation });
  const [columns, setColumns] = useState(source);
  if (source !== previous.source || generation !== previous.generation) {
    setPrevious({ source, generation });
    if (generation !== previous.generation || !sameSourceConfiguration(previous.source, source)) {
      setColumns(source);
    } else {
      const nextById = new Map(source.map(column => [getStableConfigColumnId(column), column]));
      const reconciled = columns.flatMap(column => {
        const next = nextById.get(getStableConfigColumnId(column));
        return next ? [{ ...next, title: column.title }] : [];
      });
      if (!areConfigColumnsEquivalent(columns, reconciled)) setColumns(reconciled);
    }
  }
  return [columns, setColumns] as const;
}
