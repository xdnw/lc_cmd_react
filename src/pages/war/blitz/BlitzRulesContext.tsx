import React from "react";

import type { BlitzMilitaryRules } from "@/lib/apitypes";

export const BlitzRulesContext = React.createContext<BlitzMilitaryRules | null>(null);

export function useBlitzRulesOrNull(): BlitzMilitaryRules | null {
  return React.useContext(BlitzRulesContext);
}
