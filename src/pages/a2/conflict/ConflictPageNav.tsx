import { tabItemClassName, tabStripClassName } from "@/components/ui/tabs";
import { Link, useLocation } from "react-router-dom";

const pages = [
    { path: "/conflicts", label: "Conflicts" },
    { path: "/temporary-conflicts", label: "Temporary Conflicts" },
] as const;

export default function ConflictPageNav() {
    const location = useLocation();

    return (
        <nav aria-label="Conflict views" className={`${tabStripClassName} mb-2 w-full`}>
            {pages.map((page) => {
                const active = location.pathname === page.path;
                return (
                    <Link key={page.path} to={page.path} aria-current={active ? "page" : undefined} className={tabItemClassName(active)}>{page.label}</Link>
                );
            })}
        </nav>
    );
}
