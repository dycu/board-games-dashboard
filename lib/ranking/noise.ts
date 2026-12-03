import { NOISE_Z, RankRange, rankRanges } from './rating'

// How sure a place is is worked out in rating.ts, where the score also uses it;
// this is the part the history and the list use to show it.
export { NOISE_Z, rankRanges }
export type { RankRange }

// A change of place that stays inside the range the game now has: not a real move
export function withinNoise(rankBefore: number | null, rankAfter: number, range: RankRange | undefined): boolean {
  if (rankBefore === null || rankBefore === rankAfter || !range) return false
  return rankBefore >= range.best && rankBefore <= range.worst
}
