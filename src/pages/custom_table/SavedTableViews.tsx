import { useCallback, useState } from "react";
import { Bookmark, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { sessionIdentity, useSession } from "@/components/api/SessionContext";
import { getScopeGeneration, isScopeTransitioning, useScopeGeneration } from "@/lib/sessionScope";
import type { PlaceholderTabsState } from "./PlaceholderTabs";
import { decodeSavedTableView, encodeSavedTableView, readSavedTableViews, removeTableView, saveTableView, type SavedTableView } from "./savedViewDefinition";

export default function SavedTableViews({ applied, dirty, disabled, onLoad, compact = false }: {
    applied: PlaceholderTabsState | null;
    dirty: boolean;
    disabled: boolean;
    compact?: boolean;
    onLoad: (definition: PlaceholderTabsState) => void;
}) {
    const { session, scopePending, scopeUnavailable } = useSession();
    const scope = useScopeGeneration();
    const key = "locutus:table-views:v1:" + sessionIdentity(session);
    const [open, setOpen] = useState(false);
    const [views, setViews] = useState<SavedTableView[]>([]);
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const [replace, setReplace] = useState<SavedTableView | null>(null);
    const available = !disabled && !scopePending && !scopeUnavailable;
    const current = useCallback(() => available && scope === getScopeGeneration() && !isScopeTransitioning(), [available, scope]);

    const changeOpen = useCallback((next: boolean) => {
        if (next && !current()) return;
        setOpen(next);
        setReplace(null);
        setError("");
        if (next) {
            try { setViews(readSavedTableViews(localStorage, key)); }
            catch { setViews([]); setError("Saved views could not be read."); }
            setName("");
        }
    }, [current, key]);
    const save = useCallback((event: React.FormEvent) => {
        event.preventDefault();
        if (!applied || !name.trim() || !current()) return;
        try {
            setViews(saveTableView(localStorage, key, { name: name.trim(), query: encodeSavedTableView(applied) }));
            setName("");
            setError("");
        } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save view."); }
    }, [applied, name, current, key]);
    const load = useCallback((view: SavedTableView) => {
        if (!current()) return;
        const definition = decodeSavedTableView(view.query);
        if (!definition) { setError("This view is no longer available."); return; }
        onLoad(definition);
        changeOpen(false);
    }, [current, onLoad, changeOpen]);
    const choose = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
        const view = views.find(item => item.name === event.currentTarget.dataset.view);
        if (!view) return;
        if (dirty) setReplace(view);
        else load(view);
    }, [views, dirty, load]);
    const remove = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
        const name = event.currentTarget.dataset.view;
        if (!name || !current()) return;
        try { setViews(removeTableView(localStorage, key, name)); setError(""); setReplace(null); }
        catch { setError("Could not remove view."); }
    }, [current, key]);
    const changeName = useCallback((event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value), []);
    const cancelReplace = useCallback(() => setReplace(null), []);
    const confirmReplace = useCallback(() => { if (replace) load(replace); }, [load, replace]);
    const updating = views.some(view => view.name === name.trim());

    return <Dialog open={open && available} onOpenChange={changeOpen}>
        <DialogTrigger asChild><Button type="button" size="sm" variant="ghost" disabled={!available} aria-label="Saved views" title="Saved views"
            className={`shrink-0 pointer-coarse:min-h-9 ${compact ? "max-[480px]:px-2" : ""}`}>
            <Bookmark className="size-3.5" aria-hidden /><span className={compact ? "max-[480px]:sr-only" : undefined}>Saved views</span>
        </Button></DialogTrigger>
        <DialogContent className="sm:max-w-sm" aria-describedby={undefined}>
            <DialogTitle>Saved views</DialogTitle>
            {replace ? <div className="space-y-2">
                <div className="text-sm">Replace your draft with <strong>{replace.name}</strong>?</div>
                <div className="flex justify-end gap-1"><Button variant="ghost" size="sm" onClick={cancelReplace}>Cancel</Button><Button size="sm" onClick={confirmReplace}>Replace draft</Button></div>
            </div> : <>
                <div className="max-h-[45vh] overflow-y-auto divide-y divide-border">
                    {views.length === 0 && <div className="text-sm text-muted-foreground py-2">No saved views yet.</div>}
                    {views.map(view => <div key={view.name} className="flex items-center gap-1 py-0.5">
                        <Button variant="ghost" size="sm" className="flex-1 min-w-0 justify-start pointer-coarse:min-h-9" onClick={choose} data-view={view.name} title={view.name}>
                            <span className="truncate">{view.name}</span>
                        </Button>
                        <Button variant="ghost" size="iconSm" className="shrink-0 pointer-coarse:size-9" title={`Remove ${view.name}`} aria-label={`Remove ${view.name}`} onClick={remove} data-view={view.name}><Trash2 className="size-3.5" /></Button>
                    </div>)}
                </div>
                {applied && <form onSubmit={save} className="flex items-end gap-1.5 border-t border-border pt-2">
                    <label className="flex-1 min-w-0 space-y-1 text-xs font-medium">
                        Save applied view as
                        <Input value={name} onChange={changeName} maxLength={80} placeholder="View name" />
                    </label>
                    <Button type="submit" size="sm" className="pointer-coarse:min-h-9" disabled={!name.trim()}>{updating ? "Update" : "Save"}</Button>
                </form>}
            </>}
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </DialogContent>
    </Dialog>;
}
