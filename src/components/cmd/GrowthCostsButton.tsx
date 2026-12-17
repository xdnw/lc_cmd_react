import { lazy, Suspense, type ReactNode } from "react";
import { useDialog } from "@/components/layout/DialogContext";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { GrowthProps } from "./GrowthCosts";

// Keep the entry action mounted with its command; the comparison workspace loads on demand.
const GrowthCosts = lazy(() => import("./GrowthCosts").then(module => ({ default: module.GrowthCosts })));

export default function GrowthCostsButton({ nationId, knownCityCount, startKind, startTarget, startDiscounts, initialValues, children = "Upgrade costs", ...props }: GrowthProps & Omit<ButtonProps, "children"> & { children?: ReactNode }) {
    const { showDialog } = useDialog();
    return <Button type="button" size="sm" variant="outline" {...props} onClick={event => {
        props.onClick?.(event);
        if (!event.defaultPrevented) showDialog("Upgrade costs",
            <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading…</p>}>
                <GrowthCosts nationId={nationId} knownCityCount={knownCityCount} startKind={startKind} startTarget={startTarget} startDiscounts={startDiscounts} initialValues={initialValues} />
            </Suspense>, { openInNewTab: true });
    }}>{children}</Button>;
}
