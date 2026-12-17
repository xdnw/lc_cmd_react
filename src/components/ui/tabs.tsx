"use client"

import * as React from "react"
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useId,
  startTransition,
  useLayoutEffect
} from "react"
import { cn } from "@/lib/utils"

// Split context for more granular updates
const TabsValueContext = createContext<{
  value: string
  tabsId: string
  isInitialRender: boolean
  preloadStrategy: 'none' | 'active' | 'adjacent' | 'all'
}>({
  value: "",
  tabsId: "",
  isInitialRender: true,
  preloadStrategy: 'active'
})

const TabsActionContext = createContext<{
  onChange: (value: string) => void
}>({
  onChange: () => { }
})

interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
  defaultValue?: string
  value?: string
  onValueChange?: (value: string) => void
  children: React.ReactNode
  preloadStrategy?: 'none' | 'active' | 'adjacent' | 'all'
}

// Root tabs component
const Tabs = React.memo(({
  defaultValue,
  value,
  onValueChange,
  className,
  children,
  preloadStrategy = 'active',
  ...props
}: TabsProps) => {
  const tabsId = useId()
  // Track initial render with state, not a ref
  const [isInitialRender, setIsInitialRender] = useState(true)

  // Controlled or uncontrolled state management
  const [internalValue, setInternalValue] = useState(defaultValue || "")
  const currentValue = value !== undefined ? value : internalValue

  const handleValueChange = useCallback((newValue: string) => {
    // Use startTransition for state updates to keep UI responsive
    startTransition(() => {
      if (value === undefined) {
        setInternalValue(newValue)
      }
      onValueChange?.(newValue)
    })
  }, [value, onValueChange])

  // Split context values for more targeted renders
  const valueContextValue = useMemo(() => ({
    value: currentValue,
    tabsId,
    isInitialRender,
    preloadStrategy
  }), [currentValue, tabsId, isInitialRender, preloadStrategy])

  const actionContextValue = useMemo(() => ({
    onChange: handleValueChange
  }), [handleValueChange])

  // After first render, update state
  useLayoutEffect(() => {
    setIsInitialRender(false)
  }, [])

  return (
    <TabsValueContext.Provider value={valueContextValue}>
      <TabsActionContext.Provider value={actionContextValue}>
        <div
          data-preload-strategy={preloadStrategy}
          className={cn("w-full", className)}
          {...props}
        >
          {children}
        </div>
      </TabsActionContext.Provider>
    </TabsValueContext.Provider>
  )
})
Tabs.displayName = "Tabs"

// Custom hooks for consuming context
const useTabsValue = () => useContext(TabsValueContext)
const useTabsAction = () => useContext(TabsActionContext)

// Panel tabs and route links share appearance, not semantics.
export const tabStripClassName = "inline-flex min-w-0 max-w-full flex-wrap items-end justify-start gap-x-1 border-b border-border/70"

export function tabItemClassName(active: boolean) {
  return cn(
    "relative -mb-px inline-flex min-h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2.5 text-sm font-medium transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 pointer-coarse:min-h-10 pointer-coarse:min-w-10",
    active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:bg-accent/40 hover:text-foreground",
  )
}

function enabledTabs(list: HTMLDivElement) {
  return Array.from(list.querySelectorAll<HTMLButtonElement>('button[role="tab"]')).filter(
    tab => tab.closest('[role="tablist"]') === list && !tab.disabled && tab.getAttribute("aria-disabled") !== "true",
  )
}

const TabsList = React.memo(React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, onKeyDown, ...props }, ref) => {
  const { value } = useTabsValue()
  const listRef = React.useRef<HTMLDivElement>(null)
  React.useImperativeHandle(ref, () => listRef.current!, [])

  // If the selected tab was removed/disabled, keep the strip reachable.
  // Do not select another panel implicitly.
  useLayoutEffect(() => {
    if (!listRef.current) return
    const tabs = enabledTabs(listRef.current)
    const entry = tabs.find(tab => tab.getAttribute("aria-selected") === "true") ?? tabs[0]
    for (const tab of tabs) tab.tabIndex = tab === entry ? 0 : -1
  }, [value, props.children])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const tabs = enabledTabs(event.currentTarget)
    // Not a tab, e.g. the adjacent close button in a dialog strip.
    const current = tabs.indexOf(event.target as HTMLButtonElement)
    if (current < 0) return
    const vertical = event.currentTarget.getAttribute("aria-orientation") === "vertical"
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl"
    const previous = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft"
    const next = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight"
    const index = event.key === "Home" ? 0
      : event.key === "End" ? tabs.length - 1
      : event.key === previous ? (current - 1 + tabs.length) % tabs.length
      : event.key === next ? (current + 1) % tabs.length
      : -1
    if (index < 0) return
    event.preventDefault()
    tabs[index].focus()
    if (tabs[index].getAttribute("aria-selected") !== "true") tabs[index].click()
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      {...props}
      className={cn(tabStripClassName, className)}
      onKeyDown={handleKeyDown}
    />
  )
}))
TabsList.displayName = "TabsList"

interface TabsTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  value: string
}

const TabsTrigger = React.memo(React.forwardRef<
  HTMLButtonElement,
  TabsTriggerProps
>(({ className, value, children, onClick, ...props }, ref) => {
  const { value: selectedValue, tabsId } = useTabsValue()
  const { onChange } = useTabsAction()
  const isSelected = selectedValue === value
  const disabled = props.disabled || props["aria-disabled"] === true || props["aria-disabled"] === "true"

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return
    onClick?.(event)
    if (!event.defaultPrevented) onChange(value)
  }

  return (
    <button
      {...props}
      ref={ref}
      role="tab"
      type="button"
      id={`${tabsId}-trigger-${value}`}
      aria-selected={isSelected}
      aria-controls={`${tabsId}-content-${value}`}
      tabIndex={isSelected && !disabled ? 0 : -1}
      data-state={isSelected ? "active" : "inactive"}
      onClick={handleClick}
      className={cn(tabItemClassName(isSelected), className)}
    >
      {children}
    </button>
  )
}))
TabsTrigger.displayName = "TabsTrigger"

interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string
  forceMount?: boolean
  // Add prop for adjacent index to optimize adjacent loading
  index?: number
}

// Precomputed styles for content
const contentStyles = {
  base: "mt-1 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  dark: "dark:focus-visible:ring-slate-500"
}

// Tab content component with intelligent loading
const TabsContent = React.memo(React.forwardRef<
  HTMLDivElement,
  TabsContentProps
>(({ className, value, forceMount, index, children, ...props }, ref) => {
  const { value: selectedValue, tabsId, isInitialRender, preloadStrategy } = useTabsValue()
  const isSelected = selectedValue === value

  // Calculate all values using hooks before any conditional returns
  const shouldRender = useMemo(() => {
    if (forceMount) return true
    if (isSelected) return true

    // On first render, be conservative with what we render
    if (isInitialRender) {
      if (preloadStrategy === 'none') return false
      if (preloadStrategy === 'active') return isSelected
      if (preloadStrategy === 'adjacent') {
        // If index is provided, can determine if adjacent to selected tab
        return isSelected || (index !== undefined &&
          (selectedValue === `tab-${index - 1}` || selectedValue === `tab-${index + 1}`))
      }
      if (preloadStrategy === 'all') return true

      // Default to only rendering selected tab on first render
      return isSelected
    }

    return false
  }, [forceMount, isSelected, isInitialRender, preloadStrategy, index, selectedValue])

  const memoizedClassName = useMemo(() =>
    cn(
      contentStyles.base,
      contentStyles.dark,
      !isSelected && forceMount && "hidden",
      className
    ),
    [className, isSelected, forceMount]
  )

  const contentId = `${tabsId}-content-${value}`
  const triggerId = `${tabsId}-trigger-${value}`

  // Instead of early return, conditionally render the content
  return (
    shouldRender ? (
      <div
        ref={ref}
        role="tabpanel"
        id={contentId}
        aria-labelledby={triggerId}
        tabIndex={0}
        hidden={!isSelected}
        data-state={isSelected ? "active" : "inactive"}
        className={memoizedClassName}
        {...props}
      >
        {children}
      </div>
    ) : null
  )
}))
TabsContent.displayName = "TabsContent"

export { Tabs, TabsList, TabsTrigger, TabsContent }