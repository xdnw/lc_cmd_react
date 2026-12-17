import { useState } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import CommandDialogForm, { type CommandDialogFormProps } from "@/components/cmd/CommandDialogForm";
import ArgInput from "@/components/cmd/ArgInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CM } from "@/utils/Command";
import { useSession } from "@/components/api/SessionContext";

const commandPath: ["war", "blockade", "find"] = ["war", "blockade", "find"];
const args = CM.get(commandPath).getArguments();
const fields = Object.fromEntries(args.map(arg => [arg.name, arg.getTypeBreakdown()]));
type Values = Record<string, string | string[]>;
const value = (output: Values, key: string) => String(output[key] ?? "");
type CriteriaProps = { output: Values; setOutput: (key: string, value: string) => void };

function Criteria({ output, setOutput }: CriteriaProps) {
    const { session } = useSession();
    const helper = session?.nation_name || (session?.nation ? `Nation #${session.nation}` : "Your nation");
    const [chooseAllies, setChooseAllies] = useState(() => !!output.allies);
    const [advanced, setAdvanced] = useState(() => !!output.targets || !!output.numResults);
    return <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <div className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto">
                <span className="min-w-0 truncate text-xs text-muted-foreground" title={helper}>Helper: <span className="font-medium text-foreground">{helper}</span>{session?.nation && " (you)"}</span>
                <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground" data-arg-name="myShips">
                    Ships <Input aria-label="Ships to use" inputMode="numeric" className="w-20 tabular-nums" placeholder="Current"
                        value={value(output, "myShips")} onChange={e => setOutput("myShips", e.target.value)} />
                </label>
            </div>
            <Button type="button" variant="outline" size="sm" className="shrink-0 px-1.5 pointer-coarse:min-h-9"
                aria-expanded={chooseAllies} onClick={() => setChooseAllies(open => !open)}>
                {output.allies ? "Selected allies" : "Server allies"} <ChevronDown className="size-3.5" />
            </Button>
            <Button type="button" variant={advanced ? "secondary" : "ghost"} size="sm" className="ml-auto shrink-0 px-1.5 pointer-coarse:min-h-9"
                aria-expanded={advanced} onClick={() => setAdvanced(open => !open)}><SlidersHorizontal className="size-3.5" /> Filters
                {!advanced && (output.targets || output.numResults) && <span className="size-1.5 rounded-full bg-primary" aria-label="Custom filters" />}
            </Button>
        </div>
        {chooseAllies && <div className="flex min-w-0 flex-wrap items-center gap-1" data-arg-name="allies">
            <div className="min-w-0 flex-1"><ArgInput argName="allies" breakdown={fields.allies} initialValue={value(output, "allies")}
                isOptional setOutputValue={setOutput} displayMode="focus-pane" /></div>
            {!!output.allies && <Button variant="ghost" size="sm" onClick={() => { setOutput("allies", ""); setChooseAllies(false); }}>Use server allies</Button>}
        </div>}
        {advanced && <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-40 flex-1 text-xs text-muted-foreground" data-arg-name="targets">Blockaders (all by default)
                <ArgInput argName="targets" breakdown={fields.targets} initialValue={value(output, "targets")} isOptional
                    setOutputValue={setOutput} displayMode="focus-pane" />
            </label>
            <label className="text-xs text-muted-foreground" data-arg-name="numResults">Max allies
                <Input aria-label="Max allies" inputMode="numeric" className="w-20 tabular-nums" placeholder="5"
                    value={value(output, "numResults")} onChange={e => setOutput("numResults", e.target.value)} />
            </label>
        </div>}
    </div>;
}

function draftError(output: Values) {
    for (const [key, label, min] of [["myShips", "Ships", 0], ["numResults", "Max allies", 1]] as const) {
        const raw = value(output, key);
        if (raw && (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > 2147483647)) return label + " must be a whole number" + (min ? " above zero." : ".");
    }
}

type Props = Pick<CommandDialogFormProps<["war", "blockade", "find"]>, "initialValues" | "onOutputChange" | "onRequestBack" | "backHint" | "shellHint">;

export default function BlockadeFinderForm(props: Props) {
    return <CommandDialogForm {...props} commandPath={commandPath} showCommandTitle={false}
        runLabel="Find allies" actionsLayout="sticky" draftError={draftError}
        children={ctx => <Criteria {...ctx} />} />;
}
