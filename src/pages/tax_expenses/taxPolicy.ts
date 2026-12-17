import type { CommandMessage } from "@/components/cmd/useCommandExecution";
import type { JSONValue } from "@/lib/internaltypes";
import type { CurrentTaxMember } from "./currentTaxBrackets";

export type Rate = { money: string; resources: string };
export type Rule = { filter: string; target: string };

export function validTaxRate(value: string, minimum = -1): boolean {
  return /^-?\d+$/.test(value) && Number.isInteger(Number(value)) && Number(value) >= minimum && Number(value) <= 100;
}
export function validRatePair(rate: Rate, minimum = -1): boolean {
  return validTaxRate(rate.money, minimum) && validTaxRate(rate.resources, minimum);
}

export function validPolicyMembers(members: readonly (CurrentTaxMember | null)[], allianceIds: readonly number[], requireMember = true): members is readonly CurrentTaxMember[] {
  return members.length > 0 && new Set(members.map(member => member?.id)).size === members.length &&
    members.every(member => member !== null && Number.isSafeInteger(member.id) && member.id > 0 && (!requireMember || member.position >= 2) && allianceIds.includes(member.allianceId));
}
/** The command's bracket summary duplicates its money rate; the separate
 * internal-rate line is the source for this credit-only read. Do not infer an
 * effective value from the configured required-rates report or receipt history. */
function responseBodies(messages: readonly CommandMessage[]): string[] {
  const bodies: string[] = [];
  const addEmbed = (value: unknown) => {
    if (value && typeof value === "object" && "description" in value && typeof value.description === "string") bodies.push(value.description);
  };
  for (const message of messages) {
    if (typeof message.content === "string") bodies.push(message.content);
    addEmbed(message.embed);
    if (Array.isArray(message.embeds)) message.embeds.forEach(addEmbed);
  }
  return bodies;
}

export function currentInternalRate(messages: readonly CommandMessage[]): string | null {
  const bodies = responseBodies(messages);
  const rates = new Set(bodies.flatMap(body => [...body.matchAll(/(?:^|\n)\*\*Internal tax rate:\*\*\s*(-?\d+\/-?\d+)\s*(?=\n|$)/g)].map(match => match[1])));
  if (rates.size === 1) return [...rates][0];
  if (rates.size === 0 && bodies.some(body => body.includes("your taxes do NOT go into your deposits"))) return "No deposit credit";
  return null;
}

/** The auto-bracket command also emits a "moved" summary for failed API
 * assignments. Its explicit per-nation boolean is the meaningful result. */
export function bracketAssignmentFailures(messages: readonly CommandMessage[], members: readonly CurrentTaxMember[]): string[] {
  const lines = new Set(responseBodies(messages).flatMap(body => body.split(/\r?\n/).map(line => line.trim())));
  return members.filter(member => lines.has(`${member.name}: false`)).map(member => member.name);
}

/** GuildKey persists these maps as ordered filter:target lines, not a JSON map.
 * Keep filters opaque; their meaning and validity depend on Locutus bindings. */
export function parsePolicyRules(raw: string): Rule[] {
  if (!raw.trim()) return [];
  return raw.split(/\r?\n/).filter(line => line.trim() !== "").map(line => {
    const colon = line.indexOf(":");
    return colon < 0 ? { filter: line, target: "" } : { filter: line.slice(0, colon), target: line.slice(colon + 1) };
  });
}

export function serializePolicyRules(rows: readonly Rule[]): string {
  return rows.map(({ filter, target }) => `${filter.trim()}:${target.trim()}`).join("\n");
}

export function splitRate(raw: string) {
  const [money = "", resources = ""] = raw.split("/");
  return { money: money.trim(), resources: resources.trim() };
}

export function validatePolicyRules(rows: readonly Rule[], kind: "bracket" | "credit", bracketIds: ReadonlySet<number>): string | undefined {
  if (!rows.length) return "Add a rule or clear the setting.";
  const seen = new Set<string>();
  for (const { filter, target } of rows) {
    const key = filter.trim();
    if (!key || /[:\r\n]/.test(key)) return "Enter a filter for each rule without a colon or newline.";
    if (seen.has(key)) return "Each rule needs a distinct filter.";
    seen.add(key);
    if (kind === "bracket" && (!/^\d+$/.test(target.trim()) || !bracketIds.has(Number(target)))) return "Choose an available bracket for each rule.";
    if (kind === "credit" && (!/^-?\d+\/-?\d+$/.test(target.trim()) || !validRatePair(splitRate(target)))) return "Enter money/resource rates from -1 to 100 for each rule.";
  }
}

/** Nation is a linked name in TaxEndpoints, not a numeric hidden column. Only
 * recognized P&W nation links can become mutation subjects. */
export function requiredRateNation(row: readonly JSONValue[]): { id: number; name: string } | null {
  if (typeof row[0] !== "string") return null;
  const match = row[0].match(/^\[([^\]]+)\]\(https?:\/\/politicsandwar\.com\/nation\/id=(\d+)\)$/i);
  if (!match) return null;
  const id = Number(match[2]);
  return Number.isSafeInteger(id) && id > 0 ? { id, name: match[1] } : null;
}

