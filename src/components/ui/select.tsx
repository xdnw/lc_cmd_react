import * as React from "react";
import { cn } from "@/lib/utils";
import { nativeFieldClassName } from "./input";

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

// Native select, not the searchable command argument picker. Preserve option,
// keyboard, form and platform semantics (including multi/size if supplied).
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, multiple, size, ...props }, ref) => (
    <select
      {...props}
      ref={ref}
      multiple={multiple}
      size={size}
      className={cn(
        nativeFieldClassName,
        "min-w-0 max-w-full",
        !multiple && (size === undefined || size <= 1) && "h-7 pointer-coarse:min-h-9",
        className,
      )}
    />
  ),
);
Select.displayName = "Select";
