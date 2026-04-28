import { COMMAND } from "../../lib/endpoints";
import { useDialog } from "../../components/layout/DialogContext";
import React, { useMemo } from "react";
import { RenderResponse } from "@/components/cmd/useCommandExecution";
import { WebViewCommand } from "../../lib/apitypes";
import { Link, useParams } from "react-router-dom";
import { Button } from "../../components/ui/button";
import CopyToClipboard from "../../components/ui/copytoclipboard";
import { AnyCommandPath, CommandArguments, CommandPath } from "../../utils/Command";
import { COMMANDS } from "../../lib/commands";
import CommandsPage from "../commands";
import EndpointWrapper from "@/components/api/bulkwrapper";
import type { ShowDialogFn } from "@/lib/dialog";
import { buildArgsQueryString, readRouteArgsFromLocation } from "@/lib/routeArgs";

export default function ViewCommandPage() {
    const { command } = useParams<{ command: string }>();
    const args = readRouteArgsFromLocation();
    if (!command) {
        return <CommandsPage />
    }
    return <ViewCommand command={command.split(" ") as AnyCommandPath} args={args as Partial<CommandArguments<typeof COMMANDS.commands, AnyCommandPath>>} />;
}

export function ViewCommand<P extends AnyCommandPath>(
    { command, args, className }: {
        command: P,
        args: Partial<CommandArguments<typeof COMMANDS.commands, P>>,
        className?: string
    }) {
    const { showDialog } = useDialog();
    const queryString = buildArgsQueryString(args as Record<string, string | string[] | undefined>);
    const editUrl = `${process.env.BASE_PATH}command/${command.join(" ")}${queryString ? `?${queryString}` : ""}`;

    return <>
        <Button variant="outline" size="sm" asChild>
            <Link to={editUrl}>Edit</Link>
        </Button>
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
