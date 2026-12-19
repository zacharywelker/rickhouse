"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { CompareTarget } from "@/lib/field-guide/compare";
import {
  chooseTarget,
  choosePick,
  samePick,
  sameTarget,
  type SelectionPick,
  type SelectionState,
} from "@/lib/field-guide/comparison-rows";

type Ctx = SelectionState & {
  defaultTarget: CompareTarget;
  /** Picking the one already chosen puts the selection back to its default. */
  pickTarget: (target: CompareTarget) => void;
  pickFact: (pick: SelectionPick) => void;
  clear: () => void;
  setExact: (exact: boolean) => void;
};
const Selection = createContext<Ctx>({
  target: { kind: "all" },
  pick: null,
  exact: false,
  defaultTarget: { kind: "all" },
  pickTarget: () => {},
  pickFact: () => {},
  clear: () => {},
  setExact: () => {},
});
export const useGuideSelection = () => useContext(Selection);

export function GuideSelectionProvider({
  children,
  defaultTarget = { kind: "all" },
  initial,
}: {
  children: ReactNode;
  defaultTarget?: CompareTarget;
  initial?: Partial<SelectionState>;
}) {
  const [s, set] = useState<SelectionState>({
    target: defaultTarget,
    pick: null,
    exact: false,
    ...initial,
  });
  const reset = (x: SelectionState) => choosePick(x, null, defaultTarget);
  return (
    <Selection.Provider
      value={{
        ...s,
        defaultTarget,
        pickTarget: (target) =>
          set((x) =>
            !x.pick && sameTarget(x.target, target)
              ? reset(x)
              : chooseTarget(x, target),
          ),
        pickFact: (pick) =>
          set((x) =>
            samePick(x.pick, pick) ? reset(x) : choosePick(x, pick, defaultTarget),
          ),
        clear: () => set(reset),
        setExact: (exact) => set((x) => ({ ...x, exact })),
      }}
    >
      {children}
    </Selection.Provider>
  );
}
