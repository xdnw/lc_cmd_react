import type { WebTable } from "@/lib/apitypes";
import type { JSONValue } from "@/lib/internaltypes";
import { placeholderColumns } from "@/lib/placeholders";

export const CURRENT_BRACKET_COLUMNS = placeholderColumns("TaxBracket", [
  "getid", "getalliance_id", "getname", "getmoneyrate", "getrssrate",
]);
export const CURRENT_MEMBER_COLUMNS = placeholderColumns("DBNation", [
  "gettax_id", "getalliance_id", "getposition",
]);
export const CURRENT_BRACKET_ARGS = { type: "TaxBracket", selection_str: "*", columns: CURRENT_BRACKET_COLUMNS };

export type CurrentTaxBracket = {
  id: number;
  allianceId: number;
  name: string;
  money: number;
  resources: number;
};
export type CurrentTaxMember = {
  id: number;
  name: string;
  allianceId: number;
  position: number;
  taxId: number;
};

function integer(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value.trim()))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function parseCurrentBrackets(table: WebTable | null | undefined, allianceIds: readonly number[]): CurrentTaxBracket[] {
  const knownAlliances = new Set(allianceIds);
  const brackets = new Map<number, CurrentTaxBracket>();
  for (const row of table?.cells?.slice(1) ?? []) {
    const [id, allianceId, name, money, resources] = row;
    const taxId = integer(id);
    const aa = integer(allianceId);
    const moneyRate = integer(money);
    const rssRate = integer(resources);
    if (!taxId || !aa || !knownAlliances.has(aa) || typeof name !== "string" || !name.trim()
      || moneyRate === null || rssRate === null || moneyRate > 100 || rssRate > 100) continue;
    brackets.set(taxId, { id: taxId, allianceId: aa, name: name.trim(), money: moneyRate, resources: rssRate });
  }
  return [...brackets.values()].sort((a, b) => a.allianceId - b.allianceId || a.name.localeCompare(b.name) || a.id - b.id);
}

/** Metadata is independent of the historical tax dataset. Unknown rows cannot be assigned. */
export function parseCurrentMember(id: number, name: string, cells: readonly JSONValue[] | undefined, offset = 0): CurrentTaxMember | null {
  const taxId = integer(cells?.[offset]);
  const allianceId = integer(cells?.[offset + 1]);
  const position = integer(cells?.[offset + 2]);
  if (!id || taxId === null || allianceId === null || position === null) return null;
  return { id, name, taxId, allianceId, position };
}

export function bracketRates(bracket: CurrentTaxBracket): string {
  return `${bracket.money}% / ${bracket.resources}%`;
}
export function currentBracketLabel(member: CurrentTaxMember | null, bracketsById: ReadonlyMap<number, CurrentTaxBracket>): string {
  if (!member) return "—";
  const bracket = bracketsById.get(member.taxId);
  return bracket && bracket.allianceId === member.allianceId
    ? `${bracket.name} · ${bracketRates(bracket)}`
    : member.taxId > 0 ? `#${member.taxId}` : "—";
}

export function assignmentAlliance(members: readonly (CurrentTaxMember | null)[], guildAllianceIds: readonly number[]): number | null {
  const allianceId = members[0]?.allianceId;
  if (!allianceId || !guildAllianceIds.includes(allianceId) ||
      members.some(member => !member || member.position < 2 || member.allianceId !== allianceId)) return null;
  return allianceId;
}

export function assignmentTargets(members: readonly (CurrentTaxMember | null)[], brackets: readonly CurrentTaxBracket[], guildAllianceIds: readonly number[]): CurrentTaxBracket[] {
  const alliance = assignmentAlliance(members, guildAllianceIds);
  return alliance === null ? [] : brackets.filter(bracket => bracket.allianceId === alliance
    && members.some(member => member?.taxId !== bracket.id));
}
