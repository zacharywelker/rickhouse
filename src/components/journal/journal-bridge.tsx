"use client";

import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";

/** The pour the detail pane hands to the writing area: its label, and its bottle (null for a pour from elsewhere). */
export type PourTarget = { labelId: number; bottleId: number | null };

/** What the writing area can be asked to do from elsewhere on the page. */
export type ComposerHandlers = {
  pourAnother: (target: PourTarget) => void;
  /** Task 12 fills this in; until then the composer registers a no-op. */
  startEdit: (id: number) => void;
};

type Bridge = ComposerHandlers & { register: (handlers: ComposerHandlers) => () => void };

const BridgeContext = createContext<Bridge | null>(null);

/** Provided once at page level: the detail pane calls it, the composer registers what it does. Calls before registering do nothing. */
export function JournalBridge({ children }: { children: ReactNode }) {
  const current = useRef<ComposerHandlers | null>(null);
  const bridge = useMemo<Bridge>(() => ({
    pourAnother: (target) => current.current?.pourAnother(target),
    startEdit: (id) => current.current?.startEdit(id),
    register: (handlers) => {
      current.current = handlers;
      return () => { if (current.current === handlers) current.current = null; };
    },
  }), []);
  return <BridgeContext.Provider value={bridge}>{children}</BridgeContext.Provider>;
}

export function useJournalBridge(): Bridge | null {
  return useContext(BridgeContext);
}

/** The composer's side: registers its latest handlers (re-registered every render so they never close over old state). */
export function useRegisterComposer(handlers: ComposerHandlers) {
  const bridge = useJournalBridge();
  useEffect(() => bridge?.register(handlers));
}
