import type { TaxExpenseTimeCategory } from "@/lib/apitypes";

export type TaxTimeBreakdown = "flows" | "categories";

export type TaxTimeSeries = {
  name: string;
  series: readonly number[][];
};

const flowCategories = [
  { name: "Income", expense: false },
  { name: "Expense", expense: true },
  { name: "Net", expense: false },
];

function categoryLabel(name: string) {
  switch (name.toUpperCase()) {
    case "TAX": return "Tax receipts";
    case "DEPOSIT": return "Deposits";
    case "WITHDRAWAL": return "Other outgoing transfers";
    case "GRANT": return "Expiring transfers";
    default: return name;
  }
}

/** Backend sends non-cumulative, positive income/expense quantities by category and turn. */
export function taxTimePlot(
  subjects: readonly TaxTimeSeries[],
  categories: readonly TaxExpenseTimeCategory[],
  points: number,
  breakdown: TaxTimeBreakdown,
) {
  const labels: TaxExpenseTimeCategory[] = [];
  const series: number[][] = [];
  for (const subject of subjects) {
    const selected = breakdown === "categories" ? categories : flowCategories;
    for (const category of selected) {
      const name = breakdown === "categories" ? categoryLabel(category.name) : category.name;
      labels.push({
        ...category,
        name: subjects.length > 1 ? `${subject.name} · ${name}` : name,
      });
    }
    if (breakdown === "categories") {
      series.push(...categories.map((_, i) => [...(subject.series[i] ?? [])]));
    } else {
      const income = Array<number>(points).fill(0);
      const expense = Array<number>(points).fill(0);
      categories.forEach((category, i) => {
        const totals = category.expense ? expense : income;
        subject.series[i]?.forEach((amount, j) => { if (j < points) totals[j] += amount; });
      });
      series.push(income, expense, income.map((amount, i) => amount - expense[i]));
    }
  }
  return { categories: labels, series };
}

export function scaleTaxTimeResource(series: readonly number[][], price: number): number[][] {
  return series.map(values => values.map(value => value * price));
}
