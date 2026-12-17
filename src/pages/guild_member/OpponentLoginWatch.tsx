import { useState } from "react";
import { Bell } from "lucide-react";
import CommandDialogForm from "@/components/cmd/CommandDialogForm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const LOGIN: ["alerts", "login"] = ["alerts", "login"];

// The fight owner supplies its validated, current opponent. No inferred
// subscription state: Locutus only returns the outcome of this request.
export default function OpponentLoginWatch({ enemyId, enemyName }: { enemyId: number; enemyName: string }) {
    const [open, setOpen] = useState(false);
    const target = `https://politicsandwar.com/nation/id=${enemyId}`;
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button type="button" variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-8">
            <Bell className="size-3.5" aria-hidden="true" /> Login watch
        </Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,420px)] max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogHeader className="pr-10 text-left">
                <DialogTitle className="text-base">Login watch · {enemyName}</DialogTitle>
            </DialogHeader>
            <p className="text-sm">Discord notification on their next login, within 5 days.</p>
            <CommandDialogForm commandPath={LOGIN} initialValues={{ target }} runLabel="Watch login" showCommandTitle={false}
                draftError={values => values.target !== target ? "Opponent changed. Reopen login watch." : undefined}>
                {({ output, setOutput }) => <label className="flex items-center gap-2 text-sm [@media(pointer:coarse)]:min-h-9">
                    <input type="checkbox" checked={output.doNotRequireWar === "true"}
                        onChange={event => setOutput("doNotRequireWar", event.target.checked ? "true" : "")} />
                    Allow watch without an active war
                </label>}
            </CommandDialogForm>
        </DialogContent>}
    </Dialog>;
}
