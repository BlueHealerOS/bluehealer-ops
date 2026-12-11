import type { Attribution, Bundle, Probability, Severity, TraceItem } from './types';

/** Scales and matrix of the Risk Management Plan v0.1, section 6 (BH-DHF-RM-001). The plan stays the controlled source; the tab only reads it. */
export const SEVERITIES: Severity[] = ['Catastrophic', 'Critical', 'Serious', 'Minor'];
export const PROBABILITIES: Probability[] = ['Improbable', 'Remote', 'Occasional', 'Probable', 'Frequent'];
export type Acceptability = 'acceptable' | 'alarp' | 'unacceptable';

const MATRIX: Record<Severity, Acceptability[]> = {
  Catastrophic: ['alarp', 'unacceptable', 'unacceptable', 'unacceptable', 'unacceptable'],
  Critical: ['acceptable', 'alarp', 'unacceptable', 'unacceptable', 'unacceptable'],
  Serious: ['acceptable', 'acceptable', 'alarp', 'unacceptable', 'unacceptable'],
  Minor: ['acceptable', 'acceptable', 'acceptable', 'alarp', 'alarp'],
};
export const acceptability = (s: Severity, p: Probability): Acceptability => MATRIX[s][PROBABILITIES.indexOf(p)]!;
export const ACCEPT_TEXT: Record<Acceptability, string> = { acceptable: 'Acceptable', alarp: 'ALARP', unacceptable: 'Unacceptable' };

export const FAMILIES: Record<string, string> = {
  B: 'Biocompatibility and infection', M: 'Nail body and fixation', MA: 'Magnetic actuation', MR: 'MR environment',
  P: 'Population factors', R: 'Retrieval and fail-safe', S: 'Surgical procedure', T: 'Transport mechanism', U: 'External controller and use',
};
export const familyOf = (id: string): string => /^H-([A-Z]+)\d/.exec(id)?.[1] ?? '';

export interface Hazard { item: TraceItem; severity: Severity | null; probability: Probability | null; attribution: Attribution | null; accept: Acceptability | null; population: boolean }

/** Hazards are the risk items of the bundle. H-P items are population factors: they have no estimate by design. */
export function hazardsOf(bundle: Bundle): Hazard[] {
  return bundle.trace.filter((t) => t.type === 'risk').map((item) => {
    const severity = item.severity ?? null; const probability = item.probability ?? null;
    return { item, severity, probability, attribution: item.attribution ?? null, accept: severity && probability ? acceptability(severity, probability) : null, population: familyOf(item.id) === 'P' };
  });
}

export interface RiskCounts { total: number; estimated: number; unacceptable: number; alarp: number; acceptable: number; unestimated: number; population: number; uncontrolled: number }
/** "Controlled" means a risk control item of the bundle links to the hazard. The hub layer has none yet, so this is honest, not a defect of the tab. */
export function controlsOf(id: string, bundle: Bundle): TraceItem[] {
  return bundle.trace.filter((t) => t.type === 'risk_control' && t.links.includes(id));
}
export function riskCounts(hs: Hazard[], bundle: Bundle): RiskCounts {
  const est = hs.filter((h) => h.accept);
  const real = hs.filter((h) => !h.population);
  return {
    total: real.length, estimated: est.length,
    unacceptable: est.filter((h) => h.accept === 'unacceptable').length, alarp: est.filter((h) => h.accept === 'alarp').length, acceptable: est.filter((h) => h.accept === 'acceptable').length,
    unestimated: real.filter((h) => !h.accept).length, population: hs.length - real.length,
    uncontrolled: real.filter((h) => controlsOf(h.item.id, bundle).length === 0).length,
  };
}
