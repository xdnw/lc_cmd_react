import { COMMAND } from "../../lib/endpoints";
import { useDialog } from "../../components/layout/DialogContext";
import React, { useCallback, useMemo } from "react";
import { RenderResponse } from "@/components/cmd/useCommandExecution";
import { WebViewCommand } from "../../lib/apitypes";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "../../components/ui/button";
import CopyToClipboard from "../../components/ui/copytoclipboard";
import { AnyCommandPath, CommandArguments, CommandPath } from "../../utils/Command";
import { COMMANDS } from "../../lib/commands";
import CommandsPage from "../commands";
import EndpointWrapper from "@/components/api/bulkwrapper";
import type { ShowDialogFn } from "@/lib/dialog";
import CommandPage from "./index";
import { useCommandLauncher } from "@/components/cmd/CommandLauncherContext";

export default function ViewCommandPage() {
    const { command } = useParams<{ command: string }>();
    // Server metadata "viewable" does not guarantee absence of side effects
    // (e.g. commands that populate a sheet). A URL is never execution intent.
    // Open the same editable command page for a deliberate review and run.
    return command ? <CommandPage /> : <CommandsPage />;
}

export function ViewCommand<P extends AnyCommandPath>(
    { command, args, className }: {
        command: P,
        args: Partial<CommandArguments<typeof COMMANDS.commands, P>>,
        className?: string
    }) {
    const { showDialog } = useDialog();
    const navigate = useNavigate();
    const { rememberRouteDraft } = useCommandLauncher();
    const commandPath = command.join(" ");
    const edit = useCallback(() => {
        const values = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined)) as Record<string, string | string[]>;
        const state = rememberRouteDraft({ kind: "command", path: commandPath, values });
        navigate({ pathname: `/command/${commandPath}`, search: "" }, { state });
    }, [args, commandPath, navigate, rememberRouteDraft]);

    return <>
        <Button variant="outline" size="sm" onClick={edit}>Edit</Button>
        <Button variant="outline" size="sm" asChild className="ms-1">
            <CopyToClipboard text="Copy Command" copy={`/${command.join(" ")} ${Object.entries(args).map(([key, value]) => `${key}:${value as string}`).join(" ")}`}
                className="no-underline" />
        </Button>
        <EndpointWrapper endpoint={COMMAND} args={{ data: { "": command.join(" "), ...args } as unknown as string }}>
            {({ data }) => {
                return (<div className={className}>
                    <MemoizedRenderResponse data={data} showDialog={showDialog} />
                </div>);
            }}
        </EndpointWrapper>
    </>;
}

export function MemoizedRenderResponse({ data, showDialog }: { data: WebViewCommand, showDialog: ShowDialogFn }) {
    return useMemo(() => {
        return <RenderResponse jsonArr={data.data as { [key: string]: string | object | object[] | number | number[] | string[] }[]} showDialog={showDialog} />;
    }, [data.data, showDialog]);
}
