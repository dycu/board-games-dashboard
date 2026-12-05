import { Duel, Tier, TIERS, TIER_LABELS, recheckWeight } from './rating'
import { tierReliability, TIER_TARGET } from './reliability'

// What the ranking is asking of me: games nudged after a play that duels have not
// re-placed yet, and tiers whose order is still thinly covered by duels.
export interface RankingAttention {
  recheck: string[] // game keys waiting to be re-placed
  thin: { tier: Tier; games: number; duelsNeeded: number }[] // tiers still short of duels
  total: number
}

export function rankingAttention(tiers: Record<string, Tier>, duels: Duel[]): RankingAttention {
  const recheck = [...recheckWeight(duels, tiers).keys()].filter(k => tiers[k])
  const thin: RankingAttention['thin'] = []
  for (const tier of TIERS) {
    const games = Object.keys(tiers).filter(k => tiers[k] === tier)
    const r = tierReliability(games, duels, TIER_TARGET)
    if (r && r.duelsNeeded > 0 && (r.value === null || r.value < TIER_TARGET)) thin.push({ tier, games: r.games, duelsNeeded: r.duelsNeeded })
  }
  return { recheck, thin, total: recheck.length + thin.length }
}

export function attentionMessage(a: RankingAttention): string | null {
  if (a.total === 0) return null
  const parts: string[] = []
  if (a.recheck.length > 0) {
    parts.push(`↻ ${a.recheck.length} game${a.recheck.length === 1 ? '' : 's'} you nudged ${a.recheck.length === 1 ? 'is' : 'are'} waiting to be re-placed`)
  }
  if (a.thin.length > 0) {
    const worst = [...a.thin].sort((x, y) => y.duelsNeeded - x.duelsNeeded)[0]
    parts.push(`${TIER_LABELS[worst.tier]} is thinly covered (about ${worst.duelsNeeded} more duels)`)
  }
  return parts.join(' · ')
}

export interface NudgeMemory { at: number; recheck: string[] }
export const NUDGE_COOLDOWN_MS = 12 * 60 * 60 * 1000

// A new nudge is worth saying so at once; otherwise the reminder repeats only
// after the cooldown, so it never turns into noise.
export function shouldNotify(a: RankingAttention, memory: NudgeMemory | null, now: number): boolean {
  if (a.total === 0) return false
  if (!memory) return true
  if (a.recheck.some(k => !memory.recheck.includes(k))) return true
  return now - memory.at >= NUDGE_COOLDOWN_MS
}
