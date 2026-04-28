import React from "react";

import { clamp } from "@/lib/utils";
import type { JSONValue } from "@/lib/internaltypes";

/** 0% (weak) -> red (hue 0); 100% (strong) -> green (hue 120). Smooth red→yellow→green. */
export function unitPercentStyle(percent: number): React.CSSProperties {
  const value = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  const hue = Math.round(value * 1.2);
  return {
    borderColor: `hsla(${hue}, 72%, 42%, 0.32)`,
    backgroundColor: `hsla(${hue}, 72%, 46%, 0.12)`,
    color: `hsl(${hue}, 72%, 30%)`,
  };
}

export function buildMilitarizationProgressStyle(row: JSONValue[]): React.CSSProperties | undefined {
  const percent = clamp(
    Math.round((Number(row[3]) + Number(row[4]) + Number(row[5]) + Number(row[6])) / 4),
    0,
    100,
  );
  if (percent <= 0) {
    return undefined;
  }

  const hue = Math.round(percent * 1.2);
  const strongColor = `hsla(${hue}, 78%, 44%, 0.24)`;
  const softColor = `hsla(${hue}, 78%, 44%, 0.12)`;

  return {
    backgroundImage: `linear-gradient(90deg, ${strongColor} 0%, ${softColor} ${percent}%, transparent ${percent}%, transparent 100%)`,
  };
}
