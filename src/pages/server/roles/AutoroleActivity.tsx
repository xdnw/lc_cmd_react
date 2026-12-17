import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import ArgInput from "@/components/cmd/ArgInput";
import { CM } from "@/utils/Command";
import { getAutoRoleMemberDisplayName } from "./rolesDomain";
import { exactMemberId, hasPlan, type AutoroleScope, type Review, type useAutoroleWorkflow } from "./autoroleWorkflow";
import { ReviewResult, type Names, type Result, type GuildInspection } from "./AutoroleResult";

type Workflow = ReturnType<typeof useAutoroleWorkflow>;
const memberArgument = CM.get(["role", "autorole"]).getArguments().find(arg => arg.name === "member");

export function AutoroleMemberPicker({ member, onChange }: { member: string; onChange: (value: string) => void }) {
    return memberArgument ? <ArgInput argName="member" breakdown={memberArgument.getTypeBreakdown()} initialValue={member}
        setOutputValue={(_, value) => onChange(value)} displayMode="focus-pane" /> :
        <p className="text-sm text-destructive">Member picker unavailable.</p>;
}

export function AutoroleActivity({ workflow, scope, setScope, member, setMember, context, clearContext, canMember, canGuild, memberDenial, guildDenial, names, onMember }: {
    workflow: Workflow; scope: AutoroleScope; setScope: (scope: AutoroleScope) => void;
    member: string; setMember: (member: string) => void; context?: string; clearContext: () => void;
    canMember: boolean; canGuild: boolean; memberDenial?: string; guildDenial?: string;
    names: Names; onMember: (id: string) => void;
}) {
    const review: Review<Result> | undefined = scope === "member" ? workflow.single?.target === exactMemberId(member) ? workflow.single : undefined : workflow.bulk;
    const canRun = scope === "member" ? canMember : canGuild;
    const pending = !!workflow.pending;
    const canPreview = canRun && !pending && (scope === "guild" || !!exactMemberId(member));
    const [confirm, setConfirm] = useState<Review<Result>>();
    const [guildInspection, setGuildInspection] = useState<GuildInspection>({});
    const inspectionProps = { inspection: guildInspection, onInspect: setGuildInspection };
    const apply = () => {
        if (!canPreview || !review?.preview || !hasPlan(review.preview)) return;
        if (scope === "guild" && confirm !== review) { setConfirm(review); return; }
        setConfirm(undefined);
        void workflow.run(scope, member, true);
    };
    return <div className="max-w-4xl space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
            <Select aria-label="Autorole scope" value={scope} disabled={pending} onChange={event => {
                setConfirm(undefined);
                setScope(event.target.value === "guild" ? "guild" : "member");
            }}>
                <option value="member">Single member</option>
                <option value="guild">Whole server</option>
            </Select>
            {scope === "member" && <div className="min-w-36 flex-1 max-w-sm">
                {pending ? <div className="text-sm text-muted-foreground">{(review?.preview && "result" in review.preview ? getAutoRoleMemberDisplayName(review.preview.result) : review?.applied && "result" in review.applied ? getAutoRoleMemberDisplayName(review.applied.result) : "Checking selected member…")}</div> :
                    <AutoroleMemberPicker member={member} onChange={setMember}/>}
            </div>}
            <Button size="sm" variant="outline" disabled={!canPreview} onClick={() => { setConfirm(undefined); void workflow.run(scope, member); }}>
                {(review?.applied || review?.uncertain) && <RefreshCw size={13}/>} {pending ? workflow.pending?.force ? "Applying…" : "Checking…" : review?.applied || review?.uncertain ? "Check again" : scope === "member" ? "Preview member" : "Preview all"}
            </Button>
        </div>
        {scope === "member" && context && <div className="flex items-center gap-1 text-xs text-muted-foreground"><span className="min-w-0 break-words">{context}</span><Button size="iconSm" variant="ghost" aria-label="Clear mapping context" title="Clear mapping context" onClick={clearContext}><X size={13}/></Button></div>}
        {!canRun && <p className="text-sm text-muted-foreground">{(scope === "member" ? memberDenial : guildDenial) ?? "Requires autorole permission."}</p>}
        {review?.error && <p role="alert" className="text-sm text-destructive">{review.uncertain ? "Application not confirmed. Check again before retrying. " : ""}{review.error}</p>}
        {review?.applied && <div className="space-y-1.5 border-t border-border pt-1.5">
            {review.preview ? <details><summary className="cursor-pointer text-sm font-semibold">Previous application result</summary><div className="pt-2"><ReviewResult {...inspectionProps} result={review.applied} names={names} applied onMember={canMember && !pending ? onMember : undefined}/></div></details> :
                <><h3 className="text-sm font-semibold">Application result</h3><ReviewResult {...inspectionProps} result={review.applied} names={names} applied onMember={canMember && !pending ? onMember : undefined}/></>}
        </div>}
        {review?.preview && <div className="space-y-2 border-t border-border pt-2">
            <h3 className="text-sm font-semibold">{review.applied ? "Remaining changes" : "Proposed changes"}</h3>
            <ReviewResult {...inspectionProps} result={review.preview} names={names} applied={false} onMember={canMember && !pending ? onMember : undefined}/>
            {hasPlan(review.preview) && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                <p className="text-xs text-muted-foreground">Apply checks current rules and membership again.</p>
                <div className="flex flex-wrap items-center gap-2">
                    {scope === "guild" && confirm === review && <span className="text-xs text-muted-foreground">All members in this server</span>}
                    <Button size="sm" variant={scope === "guild" && confirm === review ? "destructive" : "default"} disabled={!canPreview} onClick={apply}>
                        {scope === "guild" ? confirm === review ? "Confirm server-wide apply" : "Apply to whole server…" : "Apply to member"}
                    </Button>
                    {scope === "guild" && confirm === review && <Button size="sm" variant="ghost" onClick={() => setConfirm(undefined)}>Cancel</Button>}
                </div>
            </div>}
        </div>}
    </div>;
}
