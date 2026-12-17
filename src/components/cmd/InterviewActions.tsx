import { useCallback, useId, useMemo, useState, type ChangeEvent } from "react";
import { ExternalLink, MessageSquare } from "lucide-react";
import CommandDialogForm from "./CommandDialogForm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CM, type AnyCommandPath, type Argument, getCommandAndBehavior } from "@/utils/Command";
import type { CommandActionResult } from "./useCommandExecution";

type Subject = { id: number; name: string };
type Draft = Record<string, string | string[]>;
type Operation = { path: AnyCommandPath; label: string; argument?: string; type?: string; confirm?: string };
const operations = {
    room: { path: ["interview", "create"], label: "Create or open interview", argument: "user", type: "User" },
    find: { path: ["interview", "listmentors"], label: "Find mentor", argument: "mentees", type: "Set<DBNation>" },
    assign: { path: ["interview", "mentor"], label: "Assign mentor", argument: "mentee", type: "DBNation" },
    self: { path: ["interview", "mentee"], label: "Mentor this nation myself", argument: "mentee", type: "DBNation" },
    unassign: { path: ["interview", "unassignmentee"], label: "Unassign mentor", argument: "mentee", type: "DBNation", confirm: "Confirm unassign" },
    mine: { path: ["interview", "mymentees"], label: "My mentees report", argument: "mentees", type: "Set<DBNation>" },
    message: { path: ["interview", "interviewmessage"], label: "Send interview message", argument: "nations", type: "Set<DBNation>", confirm: "Confirm send" },
    questions: { path: ["interview", "questions", "view"], label: "View welcome message" },
    editQuestions: { path: ["interview", "questions", "set"], label: "Edit welcome message", confirm: "Confirm update" },
} satisfies Record<string, Operation>;
type OperationKey = keyof typeof operations;

// The User parser interprets a bare number as a Discord snowflake.
// The qualified nation selector resolves through Locutus's registered user.
export function interviewBinding(key: OperationKey, nationId: number): Record<string, string> | null {
    const op: Operation = operations[key];
    if (!Number.isSafeInteger(nationId) || nationId <= 0) return null;
    if (!op.argument) return {};
    const arg = CM.get(op.path).getArguments().find(arg => arg.name === op.argument);
    if (arg?.arg.type !== op.type) return null;
    return { [op.argument]: `nation:${nationId}` };
}

export function interviewDraftError(key: OperationKey, nationId: number, draft: Draft): string | undefined {
    const binding = interviewBinding(key, nationId);
    if (!binding || Object.entries(binding).some(([arg, value]) => draft[arg] !== value) || draft.force)
        return "Reopen the action from the intended nation.";
    if (key === "assign") {
        const match = typeof draft.mentor === "string" && /^(?:nation:|https:\/\/politicsandwar\.com\/nation\/id=)?(\d+)$/i.exec(draft.mentor.trim());
        const mentorId = Number(match ? match[1] : NaN);
        if (!Number.isSafeInteger(mentorId) || mentorId <= 0) return "Choose a specific nation as mentor.";
    }
    if ((key === "message" || key === "editQuestions") && (typeof draft.message !== "string" || !draft.message.trim()))
        return "Enter a message.";
    return undefined;
}

// IACommands passes original command JSON to confirmation(), adding force=true.
export function interviewReviewBlock(key: OperationKey, result: CommandActionResult, draft: Draft): string | undefined {
    if (result.status !== "action" || (key !== "assign" && key !== "self")) return undefined;
    const commands = result.messages.flatMap(frame => Array.isArray(frame.buttons) ? frame.buttons : [])
        .filter(button => typeof button?.cmd === "string" && button.cmd.trim());
    const exact = commands.length > 0 && commands.every(button => {
        try {
            const parsed = getCommandAndBehavior(button.cmd);
            if (parsed.command !== operations[key].path.join(" ") || parsed.args.force !== "true") return false;
            const keys = new Set([...Object.keys(draft), ...Object.keys(parsed.args)]);
            keys.delete("force");
            return [...keys].every(arg => (draft[arg] ?? "") === (parsed.args[arg] ?? ""));
        } catch { return false; }
    });
    return exact ? undefined : "The replacement review does not match this action. Run again.";
}

function InterviewOperation({ action, subject, onChangeResult }: { action: OperationKey; subject: Subject; onChangeResult: (action: OperationKey) => void }) {
    const op: Operation = operations[action];
    const values = useMemo(() => interviewBinding(action, subject.id), [action, subject.id]);
    const editable = useCallback((arg: Argument) => arg.name !== op.argument && arg.name !== "force", [op.argument]);
    const draftError = useCallback((draft: Draft) => interviewDraftError(action, subject.id, draft), [action, subject.id]);
    const reviewBlock = useCallback((result: CommandActionResult, draft: Draft) => interviewReviewBlock(action, result, draft), [action]);
    const readback = useCallback(() => onChangeResult(action), [action, onChangeResult]);
    if (!values) return <p role="alert" className="text-sm">Interview action unavailable.</p>;
    return <CommandDialogForm commandPath={op.path} initialValues={values} showCommandTitle={false}
        autoFocusFirstField={false} filterArguments={editable} runLabel={op.label} confirmLabel={op.confirm}
        visibleOptionalArguments={action === "message" ? ["pingMentee"] : undefined}
        draftError={draftError} reviewBlock={reviewBlock}
        onReadback={action === "assign" || action === "self" || action === "unassign" || action === "editQuestions" ? readback : undefined}
        description={action === "room" ? "Creates a room if needed; may also synchronize interview channels."
            : action === "message" ? "Queues a message in the existing interview room."
            : action === "editQuestions" ? "Changes the welcome message for new interview rooms on this server." : undefined} />;
}

const actionGroups = {
    room: ["room", "message"],
    mentor: ["find", "assign", "self", "unassign", "mine"],
    welcome: ["questions", "editQuestions"],
} satisfies Record<string, OperationKey[]>;
type ActionGroup = keyof typeof actionGroups;

export function InterviewActions({ subject, staff = false }: { subject: Subject; staff?: boolean }) {
    const [group, setGroup] = useState<ActionGroup>("room");
    const [selected, setSelected] = useState<Record<ActionGroup, OperationKey>>({ room: "room", mentor: "find", welcome: "questions" });
    const [visited, setVisited] = useState<OperationKey[]>(["room"]);
    const [revisions, setRevisions] = useState<Partial<Record<OperationKey, number>>>({});
    const actionId = useId();
    const action = selected[group];
    // Other relation reports/replacement decisions may now be stale. Keep the
    // completed operation and room result, discard the affected old forms.
    const onChangeResult = useCallback((changed: OperationKey) => {
        const affected: OperationKey[] = changed === "editQuestions" ? ["questions"] : actionGroups.mentor;
        setRevisions(previous => {
            const next = { ...previous };
            for (const key of affected) if (key !== changed) next[key] = (next[key] ?? 0) + 1;
            return next;
        });
    }, []);
    const visit = useCallback((next: OperationKey) => {
        setVisited(previous => previous.includes(next) ? previous : [...previous, next]);
    }, []);
    const changeGroup = useCallback((value: string) => {
        const next = value as ActionGroup;
        setGroup(next);
        visit(selected[next]);
    }, [selected, visit]);
    const choose = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
        const next = event.currentTarget.value as OperationKey;
        setSelected(previous => ({ ...previous, [group]: next }));
        visit(next);
    }, [group, visit]);
    const forms = (keys: readonly OperationKey[], active: OperationKey) => keys.filter(key => visited.includes(key)).map(key =>
        <div key={key + (revisions[key] ?? 0)} hidden={key !== active}>
            <InterviewOperation action={key} subject={subject} onChangeResult={onChangeResult} />
        </div>);
    return <div className="min-w-0 space-y-2">
        {staff ? <Tabs value={group} onValueChange={changeGroup}>
            <TabsList aria-label="Interview actions">
                <TabsTrigger value="room">Room</TabsTrigger>
                <TabsTrigger value="mentor">Mentoring</TabsTrigger>
                <TabsTrigger value="welcome">Welcome message</TabsTrigger>
            </TabsList>
            {(Object.keys(actionGroups) as ActionGroup[]).map(key => <TabsContent key={key} value={key} forceMount className="space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label className="text-sm font-medium" htmlFor={actionId + key}>{key === "welcome" ? "Server action" : "Action"}</label>
                    <Select id={actionId + key} className="min-w-0 flex-1" value={selected[key]} onChange={choose}>
                        {actionGroups[key].map(option => <option key={option} value={option}>{operations[option].label}</option>)}
                    </Select>
                </div>
                {forms(actionGroups[key], selected[key])}
            </TabsContent>)}
        </Tabs> : forms(["room"], action)}
        <div className="flex justify-end border-t pt-1">
            <Button asChild variant="ghost" size="sm">
                <a href="https://discord.com/app" target="_blank" rel="noreferrer">Open Discord <ExternalLink className="size-3" aria-hidden="true" /></a>
            </Button>
        </div>
    </div>;
}

export function OwnInterviewButton({ subject }: { subject: Subject }) {
    const [open, setOpen] = useState(false);
    return <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="ghost" size="sm"><MessageSquare className="size-3.5" aria-hidden="true" /> Interview</Button></DialogTrigger>
        {open && <DialogContent aria-describedby={undefined} className="max-w-[min(96vw,540px)] max-h-[88dvh] overflow-y-auto gap-2 p-3">
            <DialogTitle className="pr-8 text-base">{subject.name} · Interview</DialogTitle>
            <InterviewActions subject={subject} />
        </DialogContent>}
    </Dialog>;
}
