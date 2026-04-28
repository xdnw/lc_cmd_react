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
      && column.width === other.width
      && column.sortable === other.sortable
      && column.editable === other.editable
      && column.draggable === other.draggable
      && column.exportable === other.exportable
      && column.hideOnMobile === other.hideOnMobile
      && column.cellClassName === other.cellClassName
      && column.headerCellClassName === other.headerCellClassName
      && column.cell === other.cell
      && column.customCellRenderers === other.customCellRenderers;
  });
}

export function areConfigColumnIdListsEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((columnId, index) => columnId === right[index]);
}

export function mergeConfigColumnsState(
  current: readonly ConfigColumns[],
  next: readonly ConfigColumns[],
  previousSourceColumnIds: readonly string[],
  nextSourceColumnIds: readonly string[],
): ConfigColumns[] {
  if (current.length === 0) {
    return [...next];
  }

  const sourceStructureChanged = !areConfigColumnIdListsEqual(previousSourceColumnIds, nextSourceColumnIds);
  const nextById = new Map(next.map((column) => [getStableConfigColumnId(column), column]));
  const mergedColumns: ConfigColumns[] = [];

  for (const currentColumn of current) {
    const columnId = getStableConfigColumnId(currentColumn);
    const nextColumn = nextById.get(columnId);
    if (!nextColumn) {
      continue;
    }

    mergedColumns.push({
      ...nextColumn,
      title: currentColumn.title,
    });
    nextById.delete(columnId);
  }

  if (sourceStructureChanged && nextById.size > 0) {
    for (const nextColumn of next) {
      const columnId = getStableConfigColumnId(nextColumn);
      if (!nextById.has(columnId)) {
        continue;
      }

      mergedColumns.push(nextColumn);
      nextById.delete(columnId);
    }
  }

  return areConfigColumnsEquivalent(current, mergedColumns) ? current as ConfigColumns[] : mergedColumns;
}