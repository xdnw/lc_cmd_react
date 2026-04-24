import CopyToClipboard from "@/components/ui/copytoclipboard";
import { Button } from "@/components/ui/button";
import { useDialog } from "@/components/layout/DialogContext";
import LazyIcon from "@/components/ui/LazyIcon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toLegacySelection } from "./table_util";
import { Suspense, lazy, useCallback, useMemo } from "react";

const SHEET_CUSTOM_IMPORT_JSON_COMMAND: ["sheet_custom", "import_json"] = ["sheet_custom", "import_json"];
const LazyCommandDialogForm = lazy(() => import("@/components/cmd/CommandDialogForm"));

export function GoogleSheets({ type, selection, columns }: {
    readonly type: string;
    readonly selection: { [key: string]: string };
    readonly columns: Map<string, string | null>;
}) {
    const { showDialog } = useDialog();
    const legacySel = useMemo(() => toLegacySelection(type, selection), [type, selection]);
    const columnsArr = useMemo(() => Array.from(columns.keys()), [columns]);
    const commandInitialValues = useMemo(() => {
        const json = JSON.stringify({ [legacySel]: columnsArr });
        return {
            sheet: "",
            json,
        };
    }, [legacySel, columnsArr]);

    const manualDialogBody = useMemo(() => {
        return (
            <>
                <p className="font-semibold mb-1">Manual Google Sheets setup</p>
                <ul className="list-decimal list-inside">
                    <li className="bg-accent/20 mb-1 p-1 border-primary/5 border-2 rounded">
                        Set the google sheet tab name as the selection:<br />
                        <CopyToClipboard text={legacySel} />
                    </li>
                    <li className="bg-accent/20 mb-1 p-1 border-primary/5 border-2 rounded">
                        Set the columns as the first row of cells in the sheet tab:<br />
                        <CopyToClipboard text={columnsArr.join("\t")} />
                    </li>
                    <li className="bg-accent/20 mb-1 p-1 border-primary/5 border-2 rounded">
                        Run the discord command, with the sheet url, to autofill the remaining cells:<br />
                        <CopyToClipboard text="/sheet_custom auto" />
                    </li>
                </ul>
            </>
        );
    }, [legacySel, columnsArr]);

    const openCommandDialog = useCallback(() => {
        showDialog("Import into Google Sheets", (
            <Suspense fallback={<div className="p-2 text-sm text-muted-foreground">Loading import form...</div>}>
                <LazyCommandDialogForm
                    commandPath={SHEET_CUSTOM_IMPORT_JSON_COMMAND}
                    initialValues={commandInitialValues}
                    description="Review the generated JSON and enter the destination sheet before running the import command."
                    runLabel="Run import_json"
                    showResultDialog={true}
                    showCommandTitle={false}
                />
            </Suspense>
        ));
    }, [showDialog, commandInitialValues]);

    const openManualDialog = useCallback(() => {
        showDialog("Creating custom google sheets", manualDialogBody);
    }, [showDialog, manualDialogBody]);

    const buttonContent = useMemo(() => (
        <><LazyIcon name="Sheet" className="h-2 w-2" />&nbsp;To Google Sheets</>
    ), []);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="me-1">{buttonContent}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
                <DropdownMenuItem className="cursor-pointer" onClick={openCommandDialog}>
                    Command
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer" onClick={openManualDialog}>
                    Manual
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
