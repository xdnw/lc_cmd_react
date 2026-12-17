export type DelimitedCell = string | number | boolean | null | undefined;
export type Delimiter = "," | "\t";

// Preserve scalar values, quote delimiters, quotes and line breaks, and
// neutralize formula-like text when opened in spreadsheet software.
export function serializeDelimited(cells: readonly (readonly DelimitedCell[])[], delimiter: Delimiter): string {
    return cells.map(row => row.map(value => {
        const text = value == null ? "" : String(value);
        const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(text) && !/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)
            ? "'" + text : text;
        return safe.includes(delimiter) || /["\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    }).join(delimiter)).join("\r\n");
}

export function downloadTextFile(content: string, filename: string, mime: string): void {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const link = document.createElement("a");
    try {
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
    } finally {
        link.remove();
        // Give the browser time to consume the object URL.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
