import type { BlitzWarning, BlitzWarningCode } from "./blitzApi";
import { formatNationLabel, type BlitzNationLabel } from "./blitzLegality";

/**
 * Human-readable formatter for `BlitzWarning`. The frontend reconstructs
 * the message from `code + attackerNationId + defenderNationId + warId`
 * so the wire format does not need to ship a `detail` string at all
 * (roadmap §4 — "drop BlitzWarning.detail when the payload is
 * reconstructable from primitives"). The backend-supplied `detail`
 * field is intentionally NOT read here: every defined `BlitzWarningCode`
 * has a case below, and an unknown code falls back to its enum name so
 * removing `detail` server-side never silently drops information from
 * the UI.
 */
export function formatBlitzWarning(
  warning: BlitzWarning,
  lookupByNationId: Map<number, BlitzNationLabel>,
): string {
  const attacker = warning.attackerNationId > 0 ? formatNationLabel(warning.attackerNationId, lookupByNationId) : "";
  const defender = warning.defenderNationId > 0 ? formatNationLabel(warning.defenderNationId, lookupByNationId) : "";
  const pair = attacker && defender ? `${attacker} → ${defender}` : attacker || defender;
  const warSuffix = warning.warId > 0 ? ` (war #${warning.warId})` : "";

  switch (warning.code as BlitzWarningCode) {
    case "BELOW_WAR_RANGE":
      return `${pair}: defender below offensive war range${warSuffix}`;
    case "ABOVE_WAR_RANGE":
      return `${pair}: defender above offensive war range${warSuffix}`;
    case "UPDECLARE_TOO_STRONG":
      return `${pair}: would be an updeclare against a stronger nation${warSuffix}`;
    case "DEFENDER_SLOTTED":
      return `${defender || pair}: defender already at maximum defensive slots${warSuffix}`;
    case "DEFENDER_SPY_SLOTTED":
      return `${defender || pair}: defender already has a spy operation slotted${warSuffix}`;
    case "ATTACKER_INACTIVE":
      return `${attacker || pair}: attacker is inactive${warSuffix}`;
    case "ATTACKER_VM":
      return `${attacker || pair}: attacker is in vacation mode${warSuffix}`;
    case "DEFENDER_INACTIVE":
      return `${defender || pair}: defender is inactive${warSuffix}`;
    case "DEFENDER_VM":
      return `${defender || pair}: defender is in vacation mode${warSuffix}`;
    case "ATTACKER_AT_MAX_OFFENSIVES":
      return `${attacker || pair}: attacker has no free offensive slot${warSuffix}`;
    case "UNKNOWN_NATION":
      return `Unknown nation referenced${warSuffix}`;
    case "DUPLICATE_NATION":
      return `${pair || "Nation"}: appears more than once${warSuffix}`;
    case "NATION_ON_BOTH_SIDES":
      return `${pair || "Nation"}: appears on both sides${warSuffix}`;
    case "ACTIVE_PAIR_CONFLICT":
      return `${pair}: pair already has an active or recent war${warSuffix}`;
    case "BEIGE_DEFENDER":
      return `${defender || pair}: defender is on beige${warSuffix}`;
    case "TREATY_BLOCKED":
      return `${pair}: blocked by treaty${warSuffix}`;
    case "MANUAL_DECLARATION_REJECTED":
      return `${pair}: manual declaration rejected by planner${warSuffix}`;
    case "MANUAL_DECLARATION_FORCED":
      return `${pair}: manual declaration forced despite legality concerns${warSuffix}`;
    case "OVERRIDE_INVALID":
      return `${attacker || pair || "Override"}: override input was invalid${warSuffix}`;
    case "ALLIANCE_MISMATCH":
      return `${pair}: alliance mismatch${warSuffix}`;
    case "TARGET_NOT_ENEMY":
      return `${pair}: target is not on the opposing side${warSuffix}`;
    default:
      // Unknown code: fall back to the bare enum name. We deliberately do
      // not read warning.detail so dropping the field server-side cannot
      // change the rendered text.
      return warning.code;
  }
}
