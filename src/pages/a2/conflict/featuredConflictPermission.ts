import { FEATUREDCONFLICTPERMISSION } from "@/lib/endpoints";
import { bulkQueryOptions } from "@/lib/queries";

// One scope-bound permission result for both permanent conflict editing and publication.
// Keep it short-lived; command execution still checks the server's current authority.
export const featuredConflictPermissionOptions = () => ({
    ...bulkQueryOptions(FEATUREDCONFLICTPERMISSION.endpoint, {}, false, 30_000),
    retry: false,
});
