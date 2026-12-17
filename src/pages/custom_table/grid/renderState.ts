import type {
    TableCellModel,
    TableCellActionArgs,
    TableCellView,
    TablePageResult,
    TablePageRow,
    TableSummaryByColumnKey,
} from "./types";

function areActionArgsEqual(
    left: TableCellActionArgs | undefined,
    right: TableCellActionArgs | undefined,
): boolean {
    if (!left && !right) return true;
    if (!left || !right) return false;

    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length) return false;

    return leftKeys.every((key, index) => {
        const rightKey = rightKeys[index];
        return key === rightKey && left[key] === right[rightKey];
    });
}

export function areTableCellViewsEqual(
    left: TableCellView,
    right: TableCellView,
): boolean {
    if (left === right) return true;
    if (left.kind !== right.kind) return false;

    switch (left.kind) {
        case "text":
            return left.text === (right as TableCellView & { kind: "text" }).text;
        case "number":
        case "money":
            return (
                left.text === (right as TableCellView & { kind: "number" | "money" }).text &&
                left.value === (right as TableCellView & { kind: "number" | "money" }).value &&
                (left.tone ?? "default") === ((right as TableCellView & { kind: "number" | "money" }).tone ?? "default")
            );
        case "date":
            return (
                left.text === (right as TableCellView & { kind: "date" }).text &&
                left.value === (right as TableCellView & { kind: "date" }).value
            );
        case "boolean":
            return (
                left.value === (right as TableCellView & { kind: "boolean" }).value &&
                (left.trueLabel ?? "") ===
                    ((right as TableCellView & { kind: "boolean" }).trueLabel ?? "") &&
                (left.falseLabel ?? "") ===
                    ((right as TableCellView & { kind: "boolean" }).falseLabel ?? "")
            );
        case "badge":
            return (
                left.text === (right as TableCellView & { kind: "badge" }).text &&
                (left.tone ?? "default") ===
                    ((right as TableCellView & { kind: "badge" }).tone ?? "default")
            );
        case "link":
            return (
                left.text === (right as TableCellView & { kind: "link" }).text &&
                left.href === (right as TableCellView & { kind: "link" }).href &&
                (left.external ?? false) ===
                    ((right as TableCellView & { kind: "link" }).external ?? false)
            );
        case "html":
            return left.html === (right as TableCellView & { kind: "html" }).html;
        case "action":
            return (
                left.text === (right as TableCellView & { kind: "action" }).text &&
                left.actionId ===
                    (right as TableCellView & { kind: "action" }).actionId &&
                (left.disabled ?? false) ===
                    ((right as TableCellView & { kind: "action" }).disabled ?? false) &&
                (left.controlsRowDetails ?? false) === ((right as TableCellView & {kind: "action"}).controlsRowDetails ?? false) &&
                (left.title ?? "") ===
                    ((right as TableCellView & { kind: "action" }).title ?? "") &&
                areActionArgsEqual(
                    left.args,
                    (right as TableCellView & { kind: "action" }).args,
                )
            );
        case "stack": {
            const rightItems = (right as TableCellView & { kind: "stack" }).items;
            return (
                left.items.length === rightItems.length &&
                left.items.every((item, index) =>
                    areTableCellViewsEqual(item, rightItems[index]),
                )
            );
        }
        case "custom": {
            const rightCustom = right as TableCellView & { kind: "custom" };
            const leftPropEntries = Object.entries(left.props).sort(([a], [b]) => a.localeCompare(b));
            const rightPropEntries = Object.entries(rightCustom.props).sort(([a], [b]) => a.localeCompare(b));
            return (
                left.rendererKey === rightCustom.rendererKey &&
                leftPropEntries.length === rightPropEntries.length &&
                leftPropEntries.every(([key, value], index) => {
                    const [rightKey, rightValue] = rightPropEntries[index] ?? [];
                    return key === rightKey && value === rightValue;
                })
            );
        }
        case "empty":
            return true;
    }
}

function areTableRowCellsEqual(
    left: Record<string, TableCellModel>,
    right: Record<string, TableCellModel>,
): boolean {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length) return false;

    return leftKeys.every((key, index) => {
        const rightKey = rightKeys[index];
        return (
            key === rightKey &&
            right[rightKey] != null &&
            areTableCellModelsEqual(left[key], right[rightKey])
        );
    });
}

export function areTableCellModelsEqual(
    left: TableCellModel,
    right: TableCellModel,
): boolean {
    if (left === right) return true;

    return (
        areTableCellViewsEqual(left.view, right.view) &&
        left.sortValue === right.sortValue &&
        left.filterText === right.filterText &&
        left.exportText === right.exportText &&
        left.inspectText === right.inspectText &&
        left.copyText === right.copyText &&
        left.align === right.align
    );
}

export function areTablePageRowsEqual(
    left: TablePageRow[],
    right: TablePageRow[],
): boolean {
    if (left === right) return true;
    if (left.length !== right.length) return false;

    return left.every((row, index) => {
        const rightRow = right[index];
        return (
            row.id === rightRow?.id &&
            (row.rowClass ?? null) === (rightRow?.rowClass ?? null) &&
            areTableRowCellsEqual(row.cells, rightRow?.cells ?? {})
        );
    });
}

export function areTablePageResultsEqual(
    left: TablePageResult | null | undefined,
    right: TablePageResult | null | undefined,
): boolean {
    if (left === right) return true;
    if (!left || !right) return false;

    return (
        left.totalRowCount === right.totalRowCount &&
        left.filteredRowCount === right.filteredRowCount &&
        left.allFilteredRowsSelected === right.allFilteredRowsSelected &&
        areTablePageRowsEqual(left.rows, right.rows)
    );
}

export function areTableSummaryByColumnKeyEqual(
    left: TableSummaryByColumnKey,
    right: TableSummaryByColumnKey,
): boolean {
    if (left === right) return true;

    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length) return false;

    return leftKeys.every((key, index) => {
        const rightKey = rightKeys[index];
        const leftValue = left[key];
        const rightValue = right[rightKey];
        return (
            key === rightKey &&
            leftValue?.sum === rightValue?.sum &&
            leftValue?.avg === rightValue?.avg
        );
    });
}
