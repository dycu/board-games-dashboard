import { BacklogItem } from './list'
import { PlayedGame, playedKey } from './played'

// "Wildcard" picks: now and then let the app choose a game from a list so the
// top of it doesn't get all the plays. Each mode is a different way of
// leaving the usual best-first habit.
export type WildcardMode = 'random' | 'bottom' | 'forgotten' | 'rare'

export const WILDCARD_MODES: WildcardMode[] = ['random', 'bottom', 'forgotten', 'rare']

export const WILDCARD_LABELS: Record<WildcardMode, string> = {
  random: 'Random',
  bottom: 'From the bottom',
  forgotten: 'Forgotten',
  rare: 'Rarely played',
}

export const WILDCARD_HINTS: Record<WildcardMode, string> = {
  random: 'Any game on this list, equal odds',
  bottom: 'One of the lowest-scored games you have ranked',
  forgotten: 'Never played, or untouched the longest',
  rare: 'Random, but fewer plays means better odds',
}

interface Candidate {
  item: BacklogItem
  score: number | undefined // ★ score from my ranking, when ranked
  plays: number
  lastPlayedAt: number | null // ms; null = unknown/never
}

export interface WildcardInput {
  items: BacklogItem[]
  scoreOf: (item: BacklogItem) => number | undefined
  played: PlayedGame[]
  rng?: () => number // [0, 1)
  skip?: string[] // ids not to pick, e.g. the previous pick when rerolling
}

// How many of the lowest-scored games "From the bottom" draws from
const BOTTOM_POOL = 3

function candidates({ items, scoreOf, played }: WildcardInput): Candidate[] {
  const byKey = new Map(played.map(p => [playedKey(p), p]))
  return items.map(item => {
    const p = byKey.get(playedKey({ platform: item.platform, gameName: item.gameName }))
    return {
      item,
      score: scoreOf(item),
      plays: p?.plays ?? 0,
      lastPlayedAt: p?.lastPlayedAt ? p.lastPlayedAt.getTime() : null,
    }
  })
}

function pickOne<T>(list: T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
}

export function pickWildcard(mode: WildcardMode, input: WildcardInput): BacklogItem | null {
  const rng = input.rng ?? Math.random
  const skip = new Set(input.skip ?? [])
  let pool = candidates(input).filter(c => !skip.has(c.item.id))
  // A single game left after skipping is still better than no answer
  if (pool.length === 0) pool = candidates(input)
  if (pool.length === 0) return null

  switch (mode) {
    case 'random':
      return pickOne(pool, rng).item
    case 'bottom': {
      // Unranked games have no score to be "low" by, so they only count when nothing is ranked
      const ranked = pool.filter(c => c.score !== undefined)
      const base = ranked.length > 0 ? ranked : pool
      const lowest = [...base].sort((a, b) => (a.score ?? 0) - (b.score ?? 0)).slice(0, BOTTOM_POOL)
      return pickOne(lowest, rng).item
    }
    case 'forgotten': {
      // Never-played games go first; among them (or the rest) the longest untouched
      const never = pool.filter(c => c.lastPlayedAt === null && c.plays === 0)
      if (never.length > 0) return pickOne(never, rng).item
      const oldest = Math.min(...pool.map(c => c.lastPlayedAt ?? Infinity))
      const tied = pool.filter(c => (c.lastPlayedAt ?? Infinity) === oldest)
      return pickOne(tied, rng).item
    }
    case 'rare': {
      const weights = pool.map(c => 1 / (1 + c.plays))
      let roll = rng() * weights.reduce((a, b) => a + b, 0)
      for (let i = 0; i < pool.length; i++) {
        roll -= weights[i]
        if (roll < 0) return pool[i].item
      }
      return pool[pool.length - 1].item
    }
  }
}
