import { Tier } from '../ranking/rating'
import { BacklogItem, backlogId } from './list'
import { PlayedGame, playedGameUrl, playedKey } from './played'
import { ReminderHides, nameFor } from './longNotPlayed'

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
  random: 'Any of the games, equal odds',
  bottom: 'One of the lowest-scored good games you have ranked',
  forgotten: 'Not played yet, or untouched the longest',
  rare: 'Random, but fewer plays means better odds',
}

interface Candidate {
  item: BacklogItem
  score: number | undefined // ★ score from my ranking, when ranked
  tier: Tier | undefined
  plays: number
  lastPlayedAt: number | null // ms; null = unknown/never
}

export interface WildcardInput {
  items: BacklogItem[]
  rankOf: (item: BacklogItem) => { score?: number; tier?: Tier } | undefined
  played: PlayedGame[]
  rng?: () => number // [0, 1)
  skip?: string[] // ids not to pick, e.g. the previous pick when rerolling
}

// How many of the lowest-scored games "From the bottom" draws from
const BOTTOM_POOL = 3

function candidates({ items, rankOf, played }: WildcardInput): Candidate[] {
  const byKey = new Map(played.map(p => [playedKey(p), p]))
  return items.map(item => {
    const p = byKey.get(playedKey({ platform: item.platform, gameName: item.gameName }))
    const rank = rankOf(item)
    return {
      item,
      score: rank?.score,
      tier: rank?.tier,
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
      // The bottom of the good tier: games worth playing that rarely get picked.
      // The very bottom of the whole ranking is mostly games not worth a replay.
      // Unranked games have no score to be "low" by, so they only count when nothing is ranked
      const good = pool.filter(c => c.score !== undefined && c.tier === 'good')
      const ranked = pool.filter(c => c.score !== undefined)
      const base = good.length > 0 ? good : ranked.length > 0 ? ranked : pool
      const lowest = [...base].sort((a, b) => (a.score ?? 0) - (b.score ?? 0)).slice(0, BOTTOM_POOL)
      return pickOne(lowest, rng).item
    }
    case 'forgotten': {
      // Never-played games go first; among them (or the rest) the longest untouched
      const never = pool.filter(c => c.lastPlayedAt === null && c.plays === 0)
      if (never.length > 0) return pickOne(never, rng).item
      // Played games with no known date (BGA lifetime totals, choochoo's epoch-0
      // finishes) fell out of the fetched history, so they are the oldest of all
      const oldest = Math.min(...pool.map(c => c.lastPlayedAt ?? -Infinity))
      const tied = pool.filter(c => (c.lastPlayedAt ?? -Infinity) === oldest)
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

// Every game I know of, as pickable items — the Backlog's "Pick one for me"
// draws from all of them, not only the games already on a list: everything
// played, everything on any list, and everything ranked. Running games are left
// out (already being played), and so are the ones I asked never to be reminded
// of; snoozed ones stay, since a snooze is only about the reminders.
export function wildcardPool({ played, backlog, tiers, runningKeys, hides }: {
  played: PlayedGame[]
  backlog: BacklogItem[]
  tiers: Record<string, Tier>
  runningKeys: Set<string>
  hides: ReminderHides
}): BacklogItem[] {
  const keep = (key: string) => !runningKeys.has(key) && hides[key] !== 0
  const pool = new Map<string, BacklogItem>()
  const add = (key: string, item: BacklogItem) => {
    if (keep(key) && !pool.has(item.id)) pool.set(item.id, item)
  }
  // A game on a list goes in as that item: its play URL starts a new game
  for (const item of backlog) add(playedKey(item), item)
  // A game only played links to its own page: BGA's game panel, elsewhere the
  // latest finished table, the closest thing to "play it" we know of
  for (const g of played) {
    add(playedKey(g), { id: backlogId(g.platform, g.gameName), platform: g.platform, gameName: g.gameName, playUrl: playedGameUrl(g), lists: ['play'], addedAt: '' })
  }
  // A game only ranked has nowhere known to start it; the picker shows it without a link
  const playedByKey = new Map(played.map(p => [playedKey(p), p]))
  for (const key of Object.keys(tiers)) {
    const platform = key.slice(0, key.indexOf(':')) as BacklogItem['platform']
    const gameName = nameFor(key, playedByKey.get(key))
    add(key, { id: backlogId(platform, gameName), platform, gameName, playUrl: '', lists: ['play'], addedAt: '' })
  }
  return [...pool.values()]
}

// --- When to suggest one -------------------------------------------------

// Look at this many of the latest finished games...
export const RECENT_WINDOW = 5
// ...and suggest a wildcard once this many of them were top-tier picks.
// Games without a tier count as not top, so playing unranked games also
// counts as variety.
export const TOP_HEAVY_AT = 4

type TierName = 'top' | 'great' | 'good' | 'okay'
const TOP_TIERS: TierName[] = ['top', 'great']

// `recentTiers`: the tier of each finished game, newest first (undefined = unranked)
export function wildcardDue(recentTiers: (TierName | undefined)[]): boolean {
  const recent = recentTiers.slice(0, RECENT_WINDOW)
  if (recent.length < RECENT_WINDOW) return false
  return recent.filter(t => t && TOP_TIERS.includes(t)).length >= TOP_HEAVY_AT
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

// A seeded [0, 1) generator, so the suggestion shown today stays the same on
// every render and reload instead of re-rolling each time
export function seededRng(seed: string): () => number {
  let a = hash(seed)
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The mode of the day rotates, so the nudge doesn't become one repeating habit
export function wildcardModeForDay(day: string): WildcardMode {
  return WILDCARD_MODES[hash(day) % WILDCARD_MODES.length]
}
