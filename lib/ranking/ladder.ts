import { Duel, RatedGame, Tier, rate } from './rating'

// Where a game stands right now, in its own tier: itself plus the games just
// above and below it — what a + or − nudge is measured against.
export interface Ladder {
  self: RatedGame
  total: number // games ranked overall
  tierSize: number
  tierPos: number // 1 = best in its tier
  above: RatedGame[] // best first, the ones nearest it last
  below: RatedGame[] // nearest first
}

// Null for a game with no tier yet (nothing to compare it against)
export function standingLadder(key: string, tiers: Record<string, Tier>, duels: Duel[], span = 2): Ladder | null {
  const keys = [...new Set([...Object.keys(tiers), ...duels.flatMap(d => [d.a, d.b]), key])]
  const rated = rate(keys, duels, tiers)
  const self = rated.find(g => g.key === key)
  if (!self || !self.tier) return null
  const inTier = rated.filter(g => g.tier === self.tier)
  const i = inTier.findIndex(g => g.key === key)
  return {
    self,
    total: rated.length,
    tierSize: inTier.length,
    tierPos: i + 1,
    above: inTier.slice(Math.max(0, i - span), i),
    below: inTier.slice(i + 1, i + 1 + span),
  }
}
