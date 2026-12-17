import { CMD_BROWSER_SEARCH_PARAM_KEYS, createCmdBrowserSearchParams, type CmdBrowserState } from "@/components/cmd/cmdBrowserState";

export const COMMAND_BROWSER_PAGE_PATH = "/commands";
export const COMMAND_BROWSER_DISPLAY_PREFIX = "/";

export function createCmdBrowserSearch(state: CmdBrowserState): string {
    const searchParams = createCmdBrowserSearchParams(state);
    return searchParams.size > 0 ? `?${searchParams.toString()}` : "";
}

export function createCmdBrowserPageLocation(state: CmdBrowserState) {
    return {
        pathname: COMMAND_BROWSER_PAGE_PATH,
        search: createCmdBrowserSearch(state),
    };
}

/** Return a replacement for legacy URL arguments, or null for an already safe route. */
export function getSanitizedCommandSearch(pathname: string, search: string): {
    commandRoute: boolean;
    search: string;
} | null {
    const commandRoute = /^\/(command|view_command)\/.+/i.test(pathname);
    const browserRoute = /^\/(commands|command)\/?$/i.test(pathname);
    if (!commandRoute && !browserRoute) return null;
    const incoming = new URLSearchParams(search);
    const kept = new URLSearchParams();
    for (const [name, value] of incoming) {
        if (commandRoute) {
            if (((name === "bench" || name === "forceMountAll") && value === "1")
                || ((name === "mount" || name === "forceMount") && value === "all")) {
                kept.append(name, value);
            }
        } else if (name !== "q" && CMD_BROWSER_SEARCH_PARAM_KEYS.includes(name)) {
            kept.append(name, value);
        }
    }
    if (incoming.size === kept.size) return null;
    return { commandRoute, search: kept.size ? `?${kept.toString()}` : "" };
}
