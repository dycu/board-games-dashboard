import { Duel, RatedGame, Tier, rate, tierAbove, tierBelow } from './rating'

// Where a game stands right now, in its own tier: itself plus the games just
// above and below it — what a + or − nudge is measured against.
// The tier next to a game's own: a few of its games, the ones nearest the boundary,
// and all of them for a full list
export interface TierSample {
  tier: Tier
  examples: RatedGame[] // nearest the boundary first
  all: RatedGame[] // best first
}

export const TIER_EXAMPLES = 3

export interface Ladder {
  self: RatedGame
  total: number // games ranked overall
  tierSize: number
  tierPos: number // 1 = best in its tier
  above: RatedGame[] // best first, the ones nearest it last
  below: RatedGame[] // nearest first
  upper?: TierSample // the tier above, when it has games
  lower?: TierSample // the tier below, when it has games
}

// Null for a game with no tier yet (nothing to compare it against)
export function standingLadder(key: string, tiers: Record<string, Tier>, duels: Duel[], span = 2): Ladder | null {
  const keys = [...new Set([...Object.keys(tiers), ...duels.flatMap(d => [d.a, d.b]), key])]
  const rated = rate(keys, duels, tiers)
  const self = rated.find(g => g.key === key)
  if (!self || !self.tier) return null
  const inTier = rated.filter(g => g.tier === self.tier)
  const i = inTier.findIndex(g => g.key === key)
  const sample = (tier: Tier | null, nearestLast: boolean): TierSample | undefined => {
    if (!tier) return undefined
    const all = rated.filter(g => g.tier === tier)
    if (all.length === 0) return undefined
    // above: its worst games are the nearest; below: its best games
    const examples = nearestLast ? all.slice(-TIER_EXAMPLES).reverse() : all.slice(0, TIER_EXAMPLES)
    return { tier, examples, all }
  }
  return {
    self,
    total: rated.length,
    tierSize: inTier.length,
    tierPos: i + 1,
    above: inTier.slice(Math.max(0, i - span), i),
    below: inTier.slice(i + 1, i + 1 + span),
    upper: sample(tierAbove(self.tier), true),
    lower: sample(tierBelow(self.tier), false),
  }
}
