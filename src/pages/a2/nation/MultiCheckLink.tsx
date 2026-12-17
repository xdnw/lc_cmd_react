import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { multiCheckPath } from "./multiCheckModel";

/** A deliberate handoff for a single known nation, never a prefetch. */
export default function MultiCheckLink({ id, disabled, onClick }: { id: number; disabled?: boolean; onClick?: () => void }) {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    if (disabled) return <Button variant="outline" size="sm" disabled>Multi check</Button>;
    return <Button asChild variant="outline" size="sm">
        <Link to={multiCheckPath(id)} state={{ multiBack: true }} onClick={onClick}>Multi check</Link>
    </Button>;
}
