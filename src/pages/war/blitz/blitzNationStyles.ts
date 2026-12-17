import type React from "react";
import { clamp } from "@/lib/utils";

/** A restrained tint only. Inherit readable text in both themes. */
export function unitPercentStyle(percent: number): React.CSSProperties {
  const value = clamp(Number.isFinite(percent) ? percent : 0, 0, 100);
  const hue = Math.round(value * 1.2);
  return {
    borderColor: `hsla(${hue}, 72%, 42%, 0.3)`,
    backgroundColor: `hsla(${hue}, 72%, 46%, 0.09)`,
  };
}
