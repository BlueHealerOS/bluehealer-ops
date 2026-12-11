import type { Bundle, Graph, TraceItem, TraceType } from './types';

/** Evidence, not opinion: an item is a gap when the graph says so, a draft when it is not approved, otherwise ok. */
export type Evidence = 'gap' | 'attention' | 'ok';

export const GAP_TEXT: Record<Graph['gaps'][number]['reason'], string> = {
  no_verification: 'No verification', no_design_output: 'No design output', no_design_input: 'No design input',
  part_unmapped: 'Part not linked to a design output', constraint_unmapped: 'Constraint not linked to a design input', constraint_violated: 'Constraint violated in the register', hazard_unestimated: 'Hazard has no severity or probability',
};

export function gapMap(bundle: Bundle): Map<string, Graph['gaps'][number]['reason']> {
  return new Map((bundle.graph?.gaps ?? []).map((g) => [g.id, g.reason]));
}

export function evidenceOf(item: TraceItem, gaps: Map<string, string>): Evidence {
  if (gaps.has(item.id)) return 'gap';
  return item.status === 'draft' ? 'attention' : 'ok';
}

/** Items that link to `id`, that is the items one step further from the user need. */
export function childrenOf(id: string, items: TraceItem[]): TraceItem[] {
  return items.filter((t) => t.links.includes(id));
}

/** Roots are items that link to no item of the bundle. */
export function rootsOf(items: TraceItem[]): TraceItem[] {
  const ids = new Set(items.map((t) => t.id));
  return items.filter((t) => !t.links.some((l) => ids.has(l)));
}

export const isActiveReview = (status: string) => status !== 'resolved' && status !== 'wont_fix';

export interface Counts { items: number; drafts: number; gaps: number; violated: number; reviews: number; parts: number }
export function countsOf(bundle: Bundle): Counts {
  const gaps = bundle.graph?.gaps ?? [];
  return {
    items: bundle.trace.length, drafts: bundle.trace.filter((t) => t.status === 'draft').length, gaps: gaps.length,
    violated: gaps.filter((g) => g.reason === 'constraint_violated').length, reviews: bundle.reviews.filter((r) => isActiveReview(r.status)).length,
    parts: bundle.trace.filter((t) => t.type === 'part').length,
  };
}

export const TYPE_LABEL: Record<TraceType, string> = {
  user_need: 'User need', design_input: 'Design input', design_output: 'Design output', verification: 'Verification', validation: 'Validation', risk: 'Risk', risk_control: 'Risk control', assumption: 'Assumption', glossary: 'Glossary term', part: 'Part', constraint: 'Constraint',
};
