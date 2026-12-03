import { RatedGame } from './rating'

// How sure a place is. Two games in the same tier can't be told apart when their
// ratings differ by less than NOISE_Z standard errors of that difference (about
// one sigma at 1): their order is a coin flip that one more duel can reverse.
// A game's range is the places it could fill without passing a game that is
// clearly above or below it. Tiers always rank above one another, so they are
// never mixed, and a game with no duels yet has no range (it only has its tier).
export const NOISE_Z = 1

export interface RankRange { best: number; worst: number }

export function rankRanges(rated: RatedGame[]): Map<string, RankRange> {
  const out = new Map<string, RankRange>()
  const byTier = new Map<string, RatedGame[]>()
  for (const r of rated) {
    if (r.duels <= 0) continue
    const t = r.tier ?? 'none'
    if (!byTier.has(t)) byTier.set(t, [])
    byTier.get(t)!.push(r)
  }
  for (const group of byTier.values()) {
    for (const i of group) {
      let above = 0, below = 0
      for (const j of group) {
        if (j === i) continue
        if (Math.abs(j.rating - i.rating) > NOISE_Z * Math.sqrt(i.se ** 2 + j.se ** 2)) continue
        if (j.rank < i.rank) above++
        else below++
      }
      out.set(i.key, { best: i.rank - above, worst: i.rank + below })
    }
  }
  return out
}

// A change of place that stays inside the range the game now has: not a real move
export function withinNoise(rankBefore: number | null, rankAfter: number, range: RankRange | undefined): boolean {
  if (rankBefore === null || rankBefore === rankAfter || !range) return false
  return rankBefore >= range.best && rankBefore <= range.worst
}
