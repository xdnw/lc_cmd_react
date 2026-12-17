import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { profileComparisonPath, readProfileComparisonOrigin } from "@/lib/profileComparisonRoute";
import { readAllianceDirectorySelection } from "@/lib/allianceComparisonRoute";
export function ProfileComparisonReturnLink() {
    const origin = readProfileComparisonOrigin(useLocation().state);
    return origin ? <Button size="sm" variant="ghost" asChild className="pointer-coarse:min-h-9">
        <Link aria-label={`Back to ${origin.name}`} to={profileComparisonPath(origin)}><ArrowLeft className="size-3.5" /> {origin.name}</Link>
    </Button> : null;
}

export function AllianceDirectoryReturnLink() {
    const ids = readAllianceDirectorySelection(useLocation().state);
    return ids ? <Button size="sm" variant="ghost" className="pointer-coarse:min-h-9" asChild>
        <Link to="/alliances" state={{ allianceDirectorySelection: ids }}>
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to selection
        </Link>
    </Button> : null;
}
