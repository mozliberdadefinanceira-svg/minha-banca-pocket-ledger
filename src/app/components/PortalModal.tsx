import { useEffect, ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { forceUnlockScroll } from '../lib/scrollLock';

interface PortalModalProps {
  children: ReactNode;
}

let modalCount = 0;

export default function PortalModal({ children }: PortalModalProps) {
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    // Ensure #portal-root exists
    let root = document.getElementById('portal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'portal-root';
      document.body.appendChild(root);
    }
    setPortalRoot(root);

    modalCount++;
    if (modalCount === 1) {
      document.body.classList.add('modal-open');
    }

    return () => {
      modalCount = Math.max(0, modalCount - 1);
      if (modalCount === 0) {
        forceUnlockScroll();
      }
    };
  }, []);

  if (!portalRoot) return null;

  return createPortal(children, portalRoot);
}

