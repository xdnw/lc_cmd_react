import { formatMonetaryAmount } from "./taxExpensesState";

function barWidth(value: number, scale: number): number {
  return Number.isFinite(value) && value > 0 && scale > 0 ? Math.min(50, value / scale * 50) : 0;
}

export function TaxExpenseValueStrip({
  incomeValue, expenseValue, netValue, scale,
}: {
  incomeValue: number;
  expenseValue: number;
  netValue: number;
  scale: number;
}) {
  const incomeWidth = barWidth(Math.abs(incomeValue), scale);
  const expenseWidth = barWidth(Math.abs(expenseValue), scale);
  const netTone = netValue > 0 ? "text-emerald-700 dark:text-emerald-300"
    : netValue < 0 ? "text-rose-700 dark:text-rose-300" : "text-foreground";
  return <div className="contents @min-[650px]/tax-time:block @min-[650px]/tax-time:space-y-1">
    <div aria-hidden="true" className="relative hidden @min-[650px]/tax-time:block h-3 overflow-hidden rounded-sm border border-border/55 bg-muted/15">
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border/70" />
      {expenseWidth > 0 && <div className="absolute inset-y-px right-1/2 rounded-l-sm bg-rose-500/75" style={{ width: `${expenseWidth}%` }} />}
      {incomeWidth > 0 && <div className="absolute inset-y-px left-1/2 rounded-r-sm bg-emerald-500/75" style={{ width: `${incomeWidth}%` }} />}
    </div>
    <div className="contents text-right text-xs leading-none tabular-nums @min-[650px]/tax-time:flex @min-[650px]/tax-time:flex-wrap @min-[650px]/tax-time:items-center @min-[650px]/tax-time:gap-x-3 @min-[650px]/tax-time:gap-y-0.5">
      <span className="text-emerald-700 dark:text-emerald-300"><span className="sr-only @min-[650px]/tax-time:not-sr-only">Income </span>{formatMonetaryAmount(incomeValue)}</span>
      <span className="text-rose-700 dark:text-rose-300"><span className="sr-only @min-[650px]/tax-time:not-sr-only">Expense </span>{formatMonetaryAmount(expenseValue)}</span>
      <span className={netTone}><span className="sr-only @min-[650px]/tax-time:not-sr-only">Net </span>{formatMonetaryAmount(netValue)}</span>
    </div>
  </div>;
}
