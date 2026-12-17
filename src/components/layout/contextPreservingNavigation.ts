import { createPath, parsePath, type Path, type To } from "react-router-dom";
import { getAppRoutePrimaryPath, resolveAppRouteConfig, routeConfigs } from "@/appRoutes";
import { COMMANDS } from "@/lib/commands";

export const RETURN_TO_PARAM = "returnTo";

export type SearchParamInput = string | readonly string[] | null | undefined;

export interface BuildContextPreservedToOptions {
  to: To;
  currentSearch: string;
  preserveSearchParams?: readonly string[];
  additionalSearchParams?: Record<string, SearchParamInput>;
  requireGuild?: boolean;
  hasGuild?: boolean;
  guildSelectPath?: string;
  returnToParam?: string;
}

function isExternalTo(to: To): boolean {
  if (typeof to !== "string") {
    return false;
  }

  return /^[a-z][a-z\d+.-]*:/i.test(to) || to.startsWith("//");
}

function normalizePath(path: Partial<Path>): Partial<Path> {
  if (!path.pathname) {
    return path;
  }

  if (path.pathname.startsWith("/")) {
    return path;
  }

  return {
    ...path,
    pathname: `/${path.pathname.replace(/^\/+/, "")}`,
  };
}

function appendValues(searchParams: URLSearchParams, key: string, value: SearchParamInput): void {
  if (value == null) {
    searchParams.delete(key);
    return;
  }

  const values = Array.isArray(value) ? value : [value];
  const filteredValues = values.map((entry) => String(entry).trim()).filter(Boolean);
  searchParams.delete(key);
  filteredValues.forEach((entry) => searchParams.append(key, entry));
}

export function buildContextPreservedTo({
  to,
  currentSearch,
  preserveSearchParams = [],
  additionalSearchParams,
  requireGuild = false,
  hasGuild = false,
  guildSelectPath = "/guild_select",
  returnToParam = RETURN_TO_PARAM,
}: BuildContextPreservedToOptions): To {
  if (isExternalTo(to)) {
    return to;
  }

  const normalizedTarget = normalizePath(typeof to === "string" ? parsePath(to) : { ...to });
  const mergedSearchParams = new URLSearchParams(normalizedTarget.search ?? "");
  const currentSearchParams = new URLSearchParams(currentSearch);

  preserveSearchParams.forEach((key) => {
    if (mergedSearchParams.has(key)) {
      return;
    }

    currentSearchParams.getAll(key).forEach((value) => mergedSearchParams.append(key, value));
  });

  Object.entries(additionalSearchParams ?? {}).forEach(([key, value]) => {
    appendValues(mergedSearchParams, key, value);
  });

  const nextPath: Partial<Path> = {
    ...normalizedTarget,
    search: mergedSearchParams.size > 0 ? `?${mergedSearchParams.toString()}` : "",
  };

  if (requireGuild && !hasGuild) {
    const returnTo = getActivityReturnTo(createPath(nextPath));
    const guildSelectSearchParams = new URLSearchParams();
    if (returnTo) guildSelectSearchParams.set(returnToParam, returnTo);
    return {
      pathname: guildSelectPath,
      search: guildSelectSearchParams.size ? `?${guildSelectSearchParams.toString()}` : "",
    } satisfies Partial<Path>;
  }

  return nextPath satisfies Partial<Path>;
}

export function getSafeReturnTo(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x20\x7f]/.test(value)) return null;
  const { pathname = "" } = parsePath(value);
  if (/%(?:2f|5c|2e|25)/i.test(pathname) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(pathname)) return null;
  return value;
}

/** Only a real activity, never its prior scope, arguments or history state. */
export function getActivityReturnTo(value: string | null | undefined): string | null {
  const safe = getSafeReturnTo(value);
  if (!safe) return null;
  const pathname = (parsePath(safe).pathname ?? "").replace(/\/$/, "") || "/";
  if (pathname === "/") return "/home";
  if (/^\/(?:login|logout|oauth2|guild_select|nation_picker|register|unregister|plans)(?:\/|$)/i.test(pathname)) return null;
  const config = resolveAppRouteConfig(routeConfigs, pathname);
  if (!config) return null;
  // These identify public inspected nations/alliances, not the acting account.
  if (/^\/(?:multi(?:_v2)?|alliance)\/[1-9]\d{0,9}$/i.test(pathname)) return pathname;
  const nationMatch = /^\/nation\/([1-9]\d{0,9})$/i.exec(pathname);
  if (nationMatch && Number(nationMatch[1]) <= 2147483647) return pathname;
  const commandMatch = /^\/(?:command|view_command)\/([^/]+)$/i.exec(pathname);
  if (commandMatch) {
    try {
      const name = decodeURIComponent(commandMatch[1]);
      let node: unknown = COMMANDS.commands;
      for (const part of name.split(" ")) {
        if (!node || typeof node !== "object" || !Object.prototype.hasOwnProperty.call(node, part)) { node = null; break; }
        node = (node as Record<string, unknown>)[part];
      }
      if (node && typeof node === "object" && "help" in node && "desc" in node) {
        return "/command/" + encodeURIComponent(name);
      }
    } catch { /* malformed encoded path */ }
  }
  // Finder :nation paths select the acting nation; private IDs and all command
  // arguments are discarded. The activity can request new choices in context.
  const primary = getAppRoutePrimaryPath(config);
  const root = pathname.toLowerCase() === primary && primary !== "/view_table"
    ? primary : config.navigation?.sectionPath ?? primary;
  return root.includes(":") ? null : root;
}

export function activityEntryPath(path: string, destination: string | null): string {
  const safe = getActivityReturnTo(destination);
  if (!safe || safe === "/home") return path;
  return path + "?returnTo=" + encodeURIComponent(safe);
}
