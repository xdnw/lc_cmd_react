import * as React from "react"

import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"
import { Button, ButtonProps } from "./button.tsx"
import LazyIcon from "./LazyIcon.tsx"
import { useCallback } from "react"

export function BlockCopyButton({
  getText,
  left,
  children,
  ...props
}: {
  getText: () => string,
  left?: boolean,
} & ButtonProps) {
  const [copyStatus, setCopyStatus] = React.useState<"idle" | "copied" | "failed">("idle")
  const buttonRef = React.useRef<HTMLButtonElement>(null)

  React.useEffect(() => {
    if (copyStatus === "idle") return
    const timeout = setTimeout(() => setCopyStatus("idle"), 2000)
    return () => clearTimeout(timeout)
  }, [copyStatus])

  const handleClick = useCallback(async () => {
    setCopyStatus("idle")
    try {
      await navigator.clipboard.writeText(getText())
      setCopyStatus("copied")
    } catch {
      setCopyStatus("failed")
    }
  }, [getText])

  React.useEffect(() => {
    if (!import.meta.env.DEV) return
    const el = buttonRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width >= window.innerWidth * 0.9 || rect.height >= window.innerHeight * 0.9) {
      console.warn("[BlockCopyButton] Unexpected button size", {
        width: rect.width,
        height: rect.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        className: props.className,
        computedDisplay: getComputedStyle(el).display,
      })
    }
  }, [props.className])

  return (
    <>
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon"
          variant="outline"
          className={`h-5 w-5 rounded [&_svg]:size-3 ${left ? "" : ""}`}
          ref={buttonRef}
          aria-label="Copy"
          onClick={handleClick}
          {...props}
        >
          {copyStatus === "copied" ? <LazyIcon name="CheckIcon" /> : copyStatus === "failed" ? <LazyIcon name="TriangleAlert" className="text-destructive" /> : <LazyIcon name="ClipboardIcon" />}
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copyStatus === "copied" ? "Copied" : copyStatus === "failed" ? "Copy failed" : props["aria-label"] ?? "Copy"}</TooltipContent>
    </Tooltip>
    <span className="sr-only" role="status">{copyStatus === "idle" ? "" : copyStatus === "copied" ? "Copied" : "Copy failed"}</span>
    </>
  )
}