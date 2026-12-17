import { useCallback, useState, type MouseEvent } from "react";
import { X } from "lucide-react";
import QueryComponent from "@/components/cmd/QueryComponent";
import { allianceIds, validAllianceIds } from "../allianceRegistration";

export default function AllianceRegistrationInput({ value, names, onChange }: { value: string; names: ReadonlyMap<string, string>; onChange: (value: string) => void }) {
    const ids = allianceIds(value).split(",").filter(Boolean);
    const [pickerVersion, setPickerVersion] = useState(0);
    const addAlliance = useCallback((_: string, selected: string) => {
        const id = allianceIds(selected);
        if (!validAllianceIds(id) || id.includes(",")) return;
        const current = allianceIds(value).split(",").filter(Boolean);
        if (!current.includes(id)) onChange([...current, id].join(","));
        setPickerVersion(version => version + 1);
    }, [onChange, value]);

    const removeAlliance = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        const id = event.currentTarget.dataset.id;
        onChange(allianceIds(value).split(",").filter(other => other && other !== id).join(","));
    }, [onChange, value]);

    return (
        <div className="space-y-2">
            {ids.length > 0 && <div aria-label="Selected alliances" className="flex flex-wrap gap-1">
                {ids.map(id => <span key={id} className="flex items-center gap-1 rounded border border-border/70 bg-muted/20 px-2 py-1 text-sm">
                    {names.get(id) || id}
                    <button type="button" className="inline-flex size-5 items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground" aria-label={`Remove ${names.get(id) || id}`} data-id={id} onClick={removeAlliance}><X className="size-3.5" /></button>
                </span>)}
            </div>}
            <div className="space-y-0.5">
                <div className="text-xs text-muted-foreground">Add alliance</div>
                <QueryComponent key={pickerVersion} element="DBAlliance" multi={false} argName="Add alliance" initialValue="" setOutputValue={addAlliance} />
            </div>
        </div>
    );
}
