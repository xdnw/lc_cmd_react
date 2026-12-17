import { forwardRef, useMemo } from "react";
import { Link, useLocation, type LinkProps } from "react-router-dom";

import { useSession } from "@/components/api/SessionContext";

import {
  buildContextPreservedTo,
  getActivityReturnTo,
  type SearchParamInput,
  RETURN_TO_PARAM,
} from "./contextPreservingNavigation";

export interface ContextPreservingLinkProps extends Omit<LinkProps, "to"> {
  to: LinkProps["to"];
  preserveSearchParams?: readonly string[];
  additionalSearchParams?: Record<string, SearchParamInput>;
  requireGuild?: boolean;
  guildSelectPath?: string;
  returnToParam?: string;
}

const ContextPreservingLink = forwardRef<HTMLAnchorElement, ContextPreservingLinkProps>(function ContextPreservingLink(
  {
    to,
    preserveSearchParams,
    additionalSearchParams,
    requireGuild = false,
    guildSelectPath = "/guild_select",
    returnToParam = RETURN_TO_PARAM,
    ...props
  },
  ref,
) {
  const location = useLocation();
  const { session } = useSession();

  const resolvedTo = useMemo(() => {
    const currentActivity = to === "/login" ? (getActivityReturnTo(location.pathname + location.search)
      ?? (location.pathname === "/login" ? getActivityReturnTo(new URLSearchParams(location.search).get(RETURN_TO_PARAM)) : null)) : null;
    return buildContextPreservedTo({
      to,
      currentSearch: location.search,
      preserveSearchParams,
      additionalSearchParams: to === "/login"
        ? { ...additionalSearchParams, [RETURN_TO_PARAM]: currentActivity === "/home" ? null : currentActivity }
        : additionalSearchParams,
      requireGuild,
      hasGuild: Boolean(session?.guild),
      guildSelectPath,
      returnToParam,
    });
  }, [
    additionalSearchParams,
    guildSelectPath,
    location.pathname,
    location.search,
    preserveSearchParams,
    requireGuild,
    returnToParam,
    session?.guild,
    to,
  ]);

  return <Link {...props} ref={ref} to={resolvedTo} />;
});

export default ContextPreservingLink;
