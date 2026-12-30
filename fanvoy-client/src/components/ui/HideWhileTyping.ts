import type { ReactNode } from 'react';

import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';

/** Leaves out what can wait while the keyboard is open: the little room above it belongs to the field being filled in. */
export function HideWhileTyping({ children }: { children: ReactNode }) {
  return useKeyboardOpen() ? null : children;
}
