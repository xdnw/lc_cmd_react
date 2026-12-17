import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import CmdList from "@/components/cmd/CmdList";
import type { CommandBrowseTopic } from "@/components/cmd/commandSearch";
import { useCommandRouteDraft } from "@/components/cmd/CommandLauncherContext";
import { parseCmdBrowserStateFromSearchParams } from "@/components/cmd/cmdBrowserState";
import { COMMAND_BROWSER_DISPLAY_PREFIX } from "@/components/cmd/commandBrowserNavigation";
import { CM } from "@/utils/Command";

export default function CommandsPage() {
    const location = useLocation();
    const routeDraft = useCommandRouteDraft(location.state);
    const commands = useMemo(() => CM.getCommands(), []);
    const initialState = useMemo(() => routeDraft?.kind === "browser"
        ? routeDraft.state
        : parseCmdBrowserStateFromSearchParams(new URLSearchParams(location.search)),
    [location.search, routeDraft]);
    const [browserState, setBrowserState] = useState(initialState);
    const [browseTopic, setBrowseTopic] = useState<CommandBrowseTopic>();

    // An explicit navigation into the page may provide a fresh search. Typing
    // never writes query text to history/URL, so pasted literals stay local.
    const source = useRef({ search: location.search, routeDraft });
    useEffect(() => {
        if (source.current.search === location.search && source.current.routeDraft === routeDraft) return;
        source.current = { search: location.search, routeDraft };
        setBrowserState(initialState);
        setBrowseTopic(undefined);
    }, [initialState, location.search, routeDraft]);

    return (
        <CmdList
            commands={commands}
            prefix={COMMAND_BROWSER_DISPLAY_PREFIX}
            state={browserState}
            onStateChange={setBrowserState}
            browseTopic={browseTopic}
            onBrowseTopicChange={setBrowseTopic}
            autoFocusSearch={true}
        />
    );
}
