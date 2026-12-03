import { Duel, RatedGame, Tier, rate } from './rating'

// Where a game stands right now, in its own tier: itself plus the games just
// above and below it — what a + or − nudge is measured against.
// A place (a group of games the duels can't tell apart) next to the game's own:
// a few of its games, the ones nearest in rating to this game, and all of them
export interface PlaceSample {
  index: number // its number among the places of the tier (1 = best)
  count: number // places in the tier
  score: number // the score its games share
  examples: RatedGame[] // nearest in rating first
  all: RatedGame[] // everyone in it but this game, best first
}

export const PLACE_EXAMPLES = 3

export interface Ladder {
  self: RatedGame
  total: number // games ranked overall
  tierSize: number
  tierPos: number // 1 = best in its tier
  above: RatedGame[] // best first, the ones nearest it last
  below: RatedGame[] // nearest first
  placeAbove?: PlaceSample // the place just above its own, in its tier
  placeSame?: PlaceSample // the other games in its own place
  placeBelow?: PlaceSample // the place just below, in its tier
}

// Null for a game with no tier yet (nothing to compare it against)
export function standingLadder(key: string, tiers: Record<string, Tier>, duels: Duel[], span = 2): Ladder | null {
  const keys = [...new Set([...Object.keys(tiers), ...duels.flatMap(d => [d.a, d.b]), key])]
  const rated = rate(keys, duels, tiers)
  const self = rated.find(g => g.key === key)
  if (!self || !self.tier) return null
  const inTier = rated.filter(g => g.tier === self.tier)
  const i = inTier.findIndex(g => g.key === key)
  // Places are numbered within a tier from the best; a game with no duels is in none
  const place = (index: number | undefined): PlaceSample | undefined => {
    if (!self.band || !index || index < 1 || index > self.band.count) return undefined
    const all = inTier.filter(g => g.band?.index === index && g.key !== key)
    if (all.length === 0) return undefined
    const nearest = [...all].sort((x, y) => Math.abs(x.rating - self.rating) - Math.abs(y.rating - self.rating))
    return { index, count: self.band.count, score: all[0].score, examples: nearest.slice(0, PLACE_EXAMPLES), all }
  }
  return {
    self,
    total: rated.length,
    tierSize: inTier.length,
    tierPos: i + 1,
    above: inTier.slice(Math.max(0, i - span), i),
    below: inTier.slice(i + 1, i + 1 + span),
    placeAbove: place(self.band && self.band.index - 1),
    placeSame: place(self.band?.index),
    placeBelow: place(self.band && self.band.index + 1),
  }
}
