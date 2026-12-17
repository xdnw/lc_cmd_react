import CoalitionPolicyButton from "@/pages/coalitions/CoalitionPolicyButton";
import { useCallback, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";

import MemberFundingInspect from "./MemberFundingInspect";
import CommandLauncherButton from "@/components/cmd/CommandLauncherButton";
import { RenderResponse, getCommandResponseSummary, useCommandExecution } from "@/components/cmd/useCommandExecution";
import { useDialog } from "@/components/layout/DialogContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const WHO_COMMAND: ["who"] = ["who"];

export default function EntityReportInspect({ id, name, kind = "nation", displayName }: { id: number; name: string; kind?: "nation" | "alliance"; displayName?: string }) {
    const [open, setOpen] = useState(false);
    const [funding, setFunding] = useState(false);
    const [visitedFunding, setVisitedFunding] = useState(false);
    const { showDialog } = useDialog();
    const values = useMemo(() => ({ nationOrAlliances: `${kind === "alliance" ? "AA" : "nation"}:${id}` }), [id, kind]);
    const { run, isPending, messages } = useCommandExecution({ command: WHO_COMMAND.join(" "), values });

    const handleOpenChange = useCallback((nextOpen: boolean) => {
        setOpen(nextOpen);
        if (!nextOpen) { setFunding(false); setVisitedFunding(false); }
        if (nextOpen && !isPending) run();
    }, [isPending, run]);

    const closeInspect = useCallback(() => { setOpen(false); setFunding(false); setVisitedFunding(false); }, []);
    const publicMessages = useMemo(() => messages
        .filter((message) => message.error == null && message.action == null)
        // /who includes guild-dependent Audit and Counter buttons. This finder read
        // only presents the nation report; the complete command stays in the launcher.
        .map((message) => ({ ...message, buttons: [] })), [messages]);

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger asChild>
                <button
                    type="button"
                    className="relative inline-flex min-w-0 max-w-full items-center rounded-sm text-left font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-8"
                    aria-label={`Inspect ${name}`}
                    title={`Inspect ${name}`}
                >
                    <span className="min-w-0 truncate">{displayName ?? name}</span>
                </button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl" aria-describedby={undefined}>
                <DialogTitle className="pr-8">Inspect {name}</DialogTitle>
                <Tabs value={funding ? "funding" : "report"} onValueChange={value => { setFunding(value === "funding"); if (value === "funding") setVisitedFunding(true); }}>
                <div className="flex flex-wrap items-center gap-1.5">
                    {kind === "nation" && <TabsList className="mr-auto"><TabsTrigger value="report">Nation report</TabsTrigger><TabsTrigger value="funding">Deposit balance</TabsTrigger></TabsList>}
                    <Button asChild variant="outline" size="sm">
                        <a href={`https://politicsandwar.com/${kind}/id=${id}`} target="_blank" rel="noreferrer">
                            Open in P&amp;W <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                    </Button>
                    {kind === "alliance" && <CoalitionPolicyButton id={id} name={name} onOpen={closeInspect} />}
                    {!funding && <CommandLauncherButton
                        commandPath={WHO_COMMAND}
                        initialValues={values}
                        onClick={closeInspect}
                        variant="outline"
                        size="sm"
                    >
                        More options
                    </CommandLauncherButton>}
                </div>
                <TabsContent value="report">
                <div className="min-w-0 max-h-[72dvh] overflow-auto" aria-busy={isPending}>
                    {isPending && <p role="status" className="p-2 text-sm text-muted-foreground">Looking up {name}…</p>}
                    {messages.map((message, index) => message.error != null ? (
                        <p key={index} role="alert" className="rounded-md border border-destructive/35 bg-destructive/10 p-2 text-sm">
                            {getCommandResponseSummary(message) ?? String(message.error)}
                        </p>
                    ) : message.action != null ? (
                        <p key={index} role="alert" className="p-2 text-sm">This response requires the full command. Use More options to continue.</p>
                    ) : null)}
                    {publicMessages.length > 0 && <RenderResponse jsonArr={publicMessages} showDialog={showDialog} />}
                    {!isPending && messages.length === 0 && (
                        <p className="p-2 text-sm text-muted-foreground">No information was returned for {name}.</p>
                    )}
                </div>
                {!isPending && publicMessages.length === 0 && (
                    <Button variant="outline" size="sm" onClick={run} className="justify-self-start">Retry</Button>
                )}
                </TabsContent>
                {kind === "nation" && <TabsContent value="funding" forceMount={visitedFunding} className="min-w-0 max-h-[72dvh] overflow-auto"><MemberFundingInspect recipient={{ id, name }} /></TabsContent>}
                </Tabs>
            </DialogContent>
        </Dialog>
    );
}
