import type { ReactNode } from 'react';
import { useTriageOpen } from './shell/SideRails';

/** The number of open intake items, for a page that is not in the Tasks workspace and so has no rail. */
export function TriageOpenCount({ render }: { render: (n: number) => ReactNode }) {
  return <>{render(useTriageOpen().length)}</>;
}
