import { Tier } from './rating'

// The games a "split this tier" pass still has to look at: those in the tier
// that haven't been reviewed there yet, best first (`ordered` is the ranking
// order, so the likeliest promotions come up early). A game reviewed in one
// tier and later moved to another is looked at again in the new one.
export function splitQueue(tier: Tier, ordered: string[], tiers: Record<string, Tier>, reviewed: Record<string, Tier>): string[] {
  return ordered.filter(k => tiers[k] === tier && reviewed[k] !== tier)
}
