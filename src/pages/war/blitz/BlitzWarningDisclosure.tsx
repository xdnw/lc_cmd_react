import {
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
            {warnings.map((warning, index) => (
              <div key={`${warning.code}-${index}`} className="rounded-md border border-amber-300/25 bg-amber-50/70 px-4 py-3 text-sm text-stone-800">
                <div className="font-semibold text-stone-900">{warning.code}</div>
                <div className="mt-1 text-stone-700">{formatBlitzWarning(warning, lookupByNationId)}</div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                  {warning.attackerNationId > 0 ? <span>Attacker: {formatNationLabel(warning.attackerNationId, lookupByNationId)}</span> : null}
                  {warning.defenderNationId > 0 ? <span>Defender: {formatNationLabel(warning.defenderNationId, lookupByNationId)}</span> : null}
                  {warning.warId > 0 ? <span>War #{warning.warId}</span> : null}
                </div>
              </div>
            ))}
            {diagnostics.map((diagnostic, index) => (
              <div key={`${diagnostic.code}-${index}`} className="rounded-md border border-sky-300/25 bg-sky-50/70 px-4 py-3 text-sm text-stone-800">
                <div className="font-semibold text-stone-900">{diagnostic.code}</div>
                <div className="mt-1 text-stone-700">{diagnostic.severity}</div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                  {diagnostic.nationId > 0 ? <span>{diagnostic.nationRole}: {formatNationLabel(diagnostic.nationId, lookupByNationId)}</span> : null}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </details>
  );
}
