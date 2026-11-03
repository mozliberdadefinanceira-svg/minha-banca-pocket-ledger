import { useState, useEffect } from "react";
import { forceUnlockScroll } from "./scrollLock";

interface PrintState {
  isOpen: boolean;
  documentData: any | null;
}

let state: PrintState = {
  isOpen: false,
  documentData: null,
};

const listeners = new Set<(state: PrintState) => void>();

function setState(next: Partial<PrintState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener(state));
}

export const printActions = {
  openPrintModal: (documentData: any) => {
    setState({ isOpen: true, documentData });
  },
  closePrintModal: () => {
    setState({ isOpen: false, documentData: null });
    forceUnlockScroll();
    setTimeout(forceUnlockScroll, 100);
  },
};

interface UsePrintStoreHook {
  (): {
    isOpen: boolean;
    documentData: any;
    openPrintModal: (documentData: any) => void;
    closePrintModal: () => void;
  };
  getState: () => {
    isOpen: boolean;
    documentData: any;
    openPrintModal: (documentData: any) => void;
    closePrintModal: () => void;
  };
}

function usePrintStoreBase() {
  const [current, setCurrent] = useState<PrintState>(state);

  useEffect(() => {
    listeners.add(setCurrent);
    return () => {
      listeners.delete(setCurrent);
    };
  }, []);

  return {
    isOpen: current.isOpen,
    documentData: current.documentData,
    openPrintModal: printActions.openPrintModal,
    closePrintModal: printActions.closePrintModal,
  };
}

(usePrintStoreBase as any).getState = () => ({
  isOpen: state.isOpen,
  documentData: state.documentData,
  ...printActions,
});

export const usePrintStore = usePrintStoreBase as UsePrintStoreHook;
