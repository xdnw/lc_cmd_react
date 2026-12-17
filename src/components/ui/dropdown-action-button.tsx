import * as React from "react";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

import { Button, buttonVariants, type ButtonProps } from "./button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./dropdown-menu";

export type DropdownActionButtonProps = {
  label: React.ReactNode;
  dropdownLabel?: string;
  disabled?: boolean;
  modalMenu?: boolean;
  onDefaultAction: () => void;
  children: React.ReactNode;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  align?: "start" | "center" | "end";
  className?: string;
  contentClassName?: string;
};

export function DropdownActionButton({
  label,
  dropdownLabel = "More actions",
  disabled = false,
  modalMenu = false,
  onDefaultAction,
  children,
  variant = "default",
  size = "sm",
  align = "start",
  className,
  contentClassName,
}: DropdownActionButtonProps) {
  return (
    <div className={cn("inline-flex max-w-full rounded-md", className)}>
      <Button
        type="button"
        variant={variant}
        size={size}
        className="flex-1 rounded-r-none focus-visible:z-10"
        disabled={disabled}
        onClick={onDefaultAction}
      >
        {label}
      </Button>
      <DropdownMenu modal={modalMenu}>
        <DropdownMenuTrigger
          type="button"
          aria-label={dropdownLabel}
          disabled={disabled}
          className={cn(
            buttonVariants({ variant, size }),
            "shrink-0 rounded-l-none border-l border-border/70 px-1.5 focus-visible:z-10",
          )}
        >
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align={align} className={contentClassName}>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}