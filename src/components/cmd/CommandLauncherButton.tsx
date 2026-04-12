import { useCallback, useMemo } from "react";

import {
  resolveKnownCommandInitialValues,
  type CommandInitialValueAliases,
  type CommandInitialValuesInput,
} from "@/components/cmd/commandInitialValues";
import { useCommandLauncher } from "@/components/cmd/CommandLauncherContext";
import type { CmdBrowserState } from "@/components/cmd/cmdBrowserState";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { AnyCommandPath } from "@/utils/Command";

type CommandLauncherButtonProps = Omit<ButtonProps, "children"> & {
  commandPath: AnyCommandPath;
  initialValues?: CommandInitialValuesInput;
  argAliases?: CommandInitialValueAliases;
  browserStateSnapshot?: CmdBrowserState | null;
  children: ButtonProps["children"];
};

export default function CommandLauncherButton({
  commandPath,
  initialValues,
  argAliases,
  browserStateSnapshot = null,
  children,
  type = "button",
  onClick,
  ...buttonProps
}: CommandLauncherButtonProps) {
  const { openCommand } = useCommandLauncher();
  const commandPathString = useMemo(() => commandPath.join(" "), [commandPath]);
  const normalizedInitialValues = useMemo(
    () => resolveKnownCommandInitialValues(commandPath, initialValues, argAliases),
    [argAliases, commandPath, initialValues],
  );

  const handleClick = useCallback<NonNullable<ButtonProps["onClick"]>>((event) => {
    onClick?.(event);
    if (event.defaultPrevented) {
      return;
    }

    openCommand(commandPathString, normalizedInitialValues, browserStateSnapshot);
  }, [browserStateSnapshot, commandPathString, normalizedInitialValues, onClick, openCommand]);

  return (
    <Button type={type} onClick={handleClick} {...buttonProps}>
      {children}
    </Button>
  );
}