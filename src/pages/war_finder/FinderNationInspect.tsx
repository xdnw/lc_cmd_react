import EntityReportInspect from "@/components/cmd/EntityReportInspect";

// Finder's decision panel supplies its own report trigger label; the same
// bound report is used by comparison identities elsewhere.
export default function FinderNationInspect({ id, nation, triggerLabel = nation }: { id: number; nation: string; triggerLabel?: string }) {
    return <EntityReportInspect key={id} id={id} name={nation} displayName={triggerLabel} />;
}
