import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";

const BACKEND_READY = [
  "Preview and run share one blitz request contract.",
  "Manual declarations round-trip through planner-owned fixed edges.",
  "Run responses can include turn-aggregate replay traces.",
  "Composite activity evaluation now has a dedicated backend harness.",
] as const;

const FRONTEND_NEXT = [
  "Reducer-owned attacker and defender population workflow.",
  "Editable draft tables with warning aggregation.",
  "Shared-table expander support for nation and war detail rows.",
  "Blitz-sheet TSV export and replay frame navigation.",
] as const;

export default function BlitzPlannerShellPage() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 pb-8 pt-3 sm:px-6 lg:px-8">
      <section className="overflow-hidden rounded-[28px] border border-orange-500/25 bg-[radial-gradient(circle_at_top_left,_rgba(251,146,60,0.2),_transparent_42%),linear-gradient(135deg,_rgba(24,24,27,0.98),_rgba(41,37,36,0.94))] text-stone-50 shadow-[0_18px_80px_-36px_rgba(120,53,15,0.9)]">
        <div className="grid gap-6 px-5 py-6 sm:px-7 lg:grid-cols-[minmax(0,1fr),18rem] lg:px-8 lg:py-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-300/20 bg-orange-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-orange-100/85">
              War / Blitz
            </div>
            <div className="space-y-3">
              <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Blitz planning now has a real route, with the backend contract already live.
              </h1>
              <p className="max-w-3xl text-sm leading-6 text-stone-200/82 sm:text-base">
                This shell is the stable landing point for the upcoming reducer, compact tables, warning panel,
                replay viewer, and TSV flow. The page stays honest about the current boundary: backend planner,
                replay, and activity-evaluation seams are ready; the interactive React workflow is the next slice.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="default" size="touch">
                <Link to="/war">Back to War Finder</Link>
              </Button>
              <Button asChild variant="outline" size="touch">
                <Link to="/plans/war/blitz">Open Prototype Notes</Link>
              </Button>
            </div>
          </div>

          <div className="grid gap-3 rounded-3xl border border-white/10 bg-black/20 p-4 backdrop-blur-sm">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.24em] text-orange-100/70">Current scope</div>
              <div className="mt-2 text-2xl font-semibold text-white">Route shell only</div>
            </div>
            <div className="grid gap-2 text-sm text-stone-200/82">
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2">Backend slice verified</div>
              <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-3 py-2">Frontend workflow next</div>
              <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2">Shared table expander not landed yet</div>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr),minmax(0,1fr)]">
        <article className="rounded-[24px] border border-stone-200/70 bg-white p-5 shadow-sm shadow-stone-950/5">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-emerald-700">Backend ready</p>
            <h2 className="text-xl font-semibold text-stone-900">Contracts and planner seams already landed</h2>
          </div>
          <ul className="mt-4 grid gap-3">
            {BACKEND_READY.map((item) => (
              <li key={item} className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-stone-800">
                {item}
              </li>
            ))}
          </ul>
        </article>

        <article className="rounded-[24px] border border-stone-200/70 bg-stone-950 p-5 text-stone-100 shadow-sm shadow-stone-950/10">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-orange-200">Frontend next</p>
            <h2 className="text-xl font-semibold text-white">The remaining work belongs here</h2>
          </div>
          <ul className="mt-4 grid gap-3">
            {FRONTEND_NEXT.map((item) => (
              <li key={item} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-6 text-stone-200">
                {item}
              </li>
            ))}
          </ul>
        </article>
      </section>
    </div>
  );
}