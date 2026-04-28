import {
  BLITZ_WARNING_CODE_LABELS,
  labelFromOrdinal,
  PLANNER_DIAGNOSTIC_CODE_LABELS,
  PLANNER_DIAGNOSTIC_NATION_ROLE_LABELS,
  PLANNER_DIAGNOSTIC_SEVERITY_LABELS,
  type BlitzWarning,
  type PlannerDiagnostic,
} from "./blitzApi";
import { formatNationLabel, type BlitzNationLabel } from "./blitzLegality";
import { formatBlitzWarning } from "./blitzWarningFormat";

export function WarningDisclosure({
  warnings,
  diagnostics,
  lookupByNationId,
}: {
  warnings: BlitzWarning[];
  diagnostics: PlannerDiagnostic[];
  lookupByNationId: Map<number, BlitzNationLabel>;
}) {
  const count = warnings.length + diagnostics.length;

  return (
    <details className="rounded-md border border-border/70 bg-background p-4">
      <summary className="cursor-pointer text-sm font-semibold">Warnings ({count})</summary>
      <div className="mt-3 space-y-2">
        {count === 0 ? (
          <div className="text-sm text-muted-foreground">None.</div>
        ) : (
          <>
            {warnings.map((warning, index) => {
              const code = labelFromOrdinal(BLITZ_WARNING_CODE_LABELS, warning.codeOrdinal, `Code ${warning.codeOrdinal}`);
              return (
                <div key={`${warning.codeOrdinal}-${index}`} className="rounded-md border border-amber-300/25 bg-amber-50/70 px-4 py-3 text-sm text-stone-800">
                  <div className="font-semibold text-stone-900">{code}</div>
                  <div className="mt-1 text-stone-700">{formatBlitzWarning(warning, lookupByNationId)}</div>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                    {warning.attackerNationId > 0 ? <span>Attacker: {formatNationLabel(warning.attackerNationId, lookupByNationId)}</span> : null}
                    {warning.defenderNationId > 0 ? <span>Defender: {formatNationLabel(warning.defenderNationId, lookupByNationId)}</span> : null}
                    {warning.warId > 0 ? <span>War #{warning.warId}</span> : null}
                  </div>
                </div>
              );
            })}
            {diagnostics.map((diagnostic, index) => {
              const code = labelFromOrdinal(PLANNER_DIAGNOSTIC_CODE_LABELS, diagnostic.codeOrdinal, `Code ${diagnostic.codeOrdinal}`);
              const severity = labelFromOrdinal(PLANNER_DIAGNOSTIC_SEVERITY_LABELS, diagnostic.severityOrdinal, `Severity ${diagnostic.severityOrdinal}`);
              const nationRole = labelFromOrdinal(PLANNER_DIAGNOSTIC_NATION_ROLE_LABELS, diagnostic.nationRoleOrdinal, `Role ${diagnostic.nationRoleOrdinal}`);
              return (
                <div key={`${diagnostic.codeOrdinal}-${index}`} className="rounded-md border border-sky-300/25 bg-sky-50/70 px-4 py-3 text-sm text-stone-800">
                  <div className="font-semibold text-stone-900">{code}</div>
                  <div className="mt-1 text-stone-700">{severity}</div>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                    {diagnostic.nationId > 0 ? <span>{nationRole}: {formatNationLabel(diagnostic.nationId, lookupByNationId)}</span> : null}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </details>
  );
}
