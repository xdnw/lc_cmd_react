import { useCallback, type ChangeEvent } from "react";
import { ExternalLink } from "lucide-react";
import ArgInput from "@/components/cmd/ArgInput";
import type { Argument } from "@/utils/Command";
import { sheetIdentity, sheetValue, type AssignmentDraft } from "./assignmentSheets";

export type FieldContext = {
    output: AssignmentDraft;
    setOutput: (name: string, value: string) => void;
};
export function SheetArgument({ argument, label, output, setOutput }: FieldContext & { argument: Argument; label: string }) {
    return <label className="block min-w-0 space-y-1">
        <span className="block text-sm font-medium">{label}</span>
        <div data-arg-name={argument.name}>
            <ArgInput argName={argument.name} breakdown={argument.getTypeBreakdown()}
                initialValue={sheetValue(output, argument.name)} isOptional={argument.arg.optional}
                displayMode="focus-pane" setOutputValue={setOutput} />
        </div>
    </label>;
}

export function Toggle({ name, label, output, setOutput }: FieldContext & { name: string; label: string }) {
    const onChange = useCallback((event: ChangeEvent<HTMLInputElement>) => setOutput(name, event.target.checked ? "true" : ""), [name, setOutput]);
    return <label className="flex w-fit items-center gap-2 text-sm [@media(pointer:coarse)]:min-h-8">
        <input type="checkbox" checked={sheetValue(output, name).toLowerCase() === "true"}
            onChange={onChange} />
        {label}
    </label>;
}

export function SheetOpen({ sheet }: { sheet: string }) {
    const identity = sheetIdentity(sheet);
    if (!identity) return null;
    return <a href={identity.href} target="_blank" rel="noreferrer"
        className="inline-flex h-7 items-center gap-1 rounded px-2 text-sm hover:bg-muted focus-visible:outline [@media(pointer:coarse)]:h-9"
        title={identity.exactTab ? "Open sheet tab" : "Open spreadsheet"}
        aria-label={identity.exactTab ? "Open sheet tab" : "Open spreadsheet"}><ExternalLink size={14} /> Open</a>;
}

