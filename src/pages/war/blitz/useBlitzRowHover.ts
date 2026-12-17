import { useEffect, useRef, type RefObject } from "react";

import type { DirectedWarFact, LocalLegality } from "./blitzLegality";

// Hover highlighting for the blitz nation tables runs OUTSIDE React.
//
// Why: every pointer enter previously re-rendered both tables (hover state
// flowed through page-level useMemos into NationTableSection props). With
// 100+ rows per side the React commit cost made hover feel laggy.
//
// Instead, attach a delegated pointerover/pointerleave handler at the page
// level and toggle classes directly on rows via their
// `data-blitz-row-nation-id` attribute. The DOM mutations are O(rows) per
// hover transition with no React reconciliation. The relationship maps
// (fighting, range) are kept in a ref so re-renders refresh them without
// reattaching listeners.

const HOVER_CLASS_OPACITY_FADE = "blitz-hover-fade";
const HOVER_CLASS_HOVERED = "blitz-hover-self";
const HOVER_CLASS_OFF_FIGHT = "blitz-hover-off-fight";
const HOVER_CLASS_DEF_FIGHT = "blitz-hover-def-fight";
const HOVER_CLASS_BOTH_FIGHT = "blitz-hover-both-fight";
const HOVER_CLASS_OFF_RANGE = "blitz-hover-off-range";
const HOVER_CLASS_DEF_RANGE = "blitz-hover-def-range";
const HOVER_CLASS_BOTH_RANGE = "blitz-hover-both-range";

const ALL_HOVER_CLASSES = [
  HOVER_CLASS_OPACITY_FADE,
  HOVER_CLASS_HOVERED,
  HOVER_CLASS_OFF_FIGHT,
  HOVER_CLASS_DEF_FIGHT,
  HOVER_CLASS_BOTH_FIGHT,
  HOVER_CLASS_OFF_RANGE,
  HOVER_CLASS_DEF_RANGE,
  HOVER_CLASS_BOTH_RANGE,
];

const ROW_ATTR = "data-blitz-row-nation-id";
const ROW_SELECTOR = `[${ROW_ATTR}]`;

type HoverInputs = {
  warFactsByNationId: Map<number, DirectedWarFact[]>;
  legality: LocalLegality;
};

export function useBlitzRowHover(
  containerRefs: ReadonlyArray<RefObject<HTMLElement | null>>,
  inputs: HoverInputs,
  // Pass a value that flips/changes when the consumer thinks the refs may
  // have become valid (typically `hasTables` or the row count). The
  // ref objects themselves are stable across renders so React would not
  // re-run a deps-on-refs effect when sections finally mount.
  attachKey: unknown,
): void {
  const inputsRef = useRef(inputs);
  const refreshRef = useRef<(() => void) | null>(null);
  const { warFactsByNationId, legality } = inputs;

  useEffect(() => {
    inputsRef.current = { warFactsByNationId, legality };
    refreshRef.current?.();
  }, [warFactsByNationId, legality]);

  useEffect(() => {
    const containers = containerRefs
      .map((ref) => ref.current)
      .filter((value): value is HTMLElement => Boolean(value));
    if (containers.length === 0) return;

    let hoveredNationId: number | null = null;

    const allRows = (): HTMLElement[] => {
      const rows: HTMLElement[] = [];
      containers.forEach((container) => {
        container.querySelectorAll<HTMLElement>(ROW_SELECTOR).forEach((row) => rows.push(row));
      });
      return rows;
    };

    const clearAll = (): void => {
      allRows().forEach((row) => {
        row.classList.remove(...ALL_HOVER_CLASSES);
      });
    };

    const applyHighlights = (): void => {
      if (hoveredNationId == null) {
        clearAll();
        return;
      }
      const subjectId = hoveredNationId;
      const { warFactsByNationId, legality } = inputsRef.current;
      const facts = warFactsByNationId.get(subjectId) ?? [];
      const offensiveFighting = new Set<number>();
      const defensiveFighting = new Set<number>();
      facts.forEach((fact) => {
        if (fact.declarerNationId === hoveredNationId) offensiveFighting.add(fact.targetNationId);
        if (fact.targetNationId === hoveredNationId) defensiveFighting.add(fact.declarerNationId);
      });

      allRows().forEach((row) => {
        const id = Number(row.getAttribute(ROW_ATTR));
        const classList = row.classList;
        // Reset (cheaper than per-class toggle since we'll re-add only what's needed)
        classList.remove(...ALL_HOVER_CLASSES);

        const isSelf = id === hoveredNationId;
        const isOffFight = offensiveFighting.has(id);
        const isDefFight = defensiveFighting.has(id);
        const isOffRange = !isOffFight && legality.isLegal(subjectId, id);
        const isDefRange = !isDefFight && legality.isLegal(id, subjectId);
        const isRelated = isSelf || isOffFight || isDefFight || isOffRange || isDefRange;

        if (isSelf) classList.add(HOVER_CLASS_HOVERED);
        if (isOffFight && isDefFight) classList.add(HOVER_CLASS_BOTH_FIGHT);
        else if (isOffFight) classList.add(HOVER_CLASS_OFF_FIGHT);
        else if (isDefFight) classList.add(HOVER_CLASS_DEF_FIGHT);

        if (isOffRange && isDefRange) classList.add(HOVER_CLASS_BOTH_RANGE);
        else if (isOffRange) classList.add(HOVER_CLASS_OFF_RANGE);
        else if (isDefRange) classList.add(HOVER_CLASS_DEF_RANGE);

        if (!isRelated) classList.add(HOVER_CLASS_OPACITY_FADE);
      });
    };

    let pendingFrame: number | null = null;
    const scheduleApply = (): void => {
      if (pendingFrame != null) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = null;
        applyHighlights();
      });
    };

    refreshRef.current = scheduleApply;
    const handlePointerOver = (event: Event): void => {
      if ((event as PointerEvent).pointerType === "touch") return;
      const target = event.target as Element | null;
      const row = target?.closest<HTMLElement>(ROW_SELECTOR);
      if (!row) { handlePointerLeaveContainer(); return; }
      const id = Number(row.getAttribute(ROW_ATTR));
      if (!Number.isFinite(id) || id <= 0) return;
      if (id === hoveredNationId) return;
      hoveredNationId = id;
      scheduleApply();
    };

    const handlePointerLeaveContainer = (): void => {
      if (hoveredNationId == null) return;
      hoveredNationId = null;
      scheduleApply();
    };

    // A virtual row can mount or acquire a new ID while the pointer stays
    // still. Refresh just the mounted relationship decorations, not React or
    // the full opposing roster. Observe no class/style changes of our own.
    const rowsChanged = new MutationObserver(() => {
      if (hoveredNationId != null) scheduleApply();
    });
    containers.forEach((container) => {
      rowsChanged.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: [ROW_ATTR] });
      container.addEventListener("pointerover", handlePointerOver);
      container.addEventListener("pointerleave", handlePointerLeaveContainer);
      container.addEventListener("pointercancel", handlePointerLeaveContainer);
    });

    return () => {
      refreshRef.current = null;
      rowsChanged.disconnect();
      if (pendingFrame != null) cancelAnimationFrame(pendingFrame);
      containers.forEach((container) => {
        container.removeEventListener("pointerover", handlePointerOver);
        container.removeEventListener("pointerleave", handlePointerLeaveContainer);
        container.removeEventListener("pointercancel", handlePointerLeaveContainer);
      });
      clearAll();
    };
  }, [attachKey, containerRefs]);
}
