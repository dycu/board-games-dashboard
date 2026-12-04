import { Platform } from '../types'
import { Tier } from '../ranking/rating'
import { PlayedGame, playedKey } from './played'
import { BacklogItem, backlogId, listsOf } from './list'

// How long a favourite can go unplayed before it is suggested again — the
// very best sooner than the merely great
export const REMIND_AFTER_DAYS: Record<'top' | 'great', number> = { top: 30, great: 60 }

// How long "remind me later" keeps a game out of the list
export const SNOOZE_DAYS = 30

const DAY = 864e5

// key → hidden until (ms); 0 hides it for good
export type ReminderHides = Record<string, number>

export function isHidden(hides: ReminderHides, key: string, now: number): boolean {
  const until = hides[key]
  if (until === undefined) return false
  return until === 0 || until > now
}

export interface LongNotPlayedRow {
  key: string
  platform: Platform
  gameName: string
  tier: 'top' | 'great'
  lastPlayedAt: Date | null
  plays: number
  gameUrl: string | null
}

// A ranked game that was never seen in the history has no name of its own,
// so the lowercased key is made readable again
function titleCase(s: string): string {
  return s.replace(/\b\w/g, c => c.toUpperCase())
}

// How a game is shown, by its ranking key: the name from the history when it
// was played, else the caller's lookup, else the key made readable
export function nameFor(key: string, p: PlayedGame | undefined, nameOf?: (key: string) => string): string {
  return p?.gameName ?? nameOf?.(key) ?? titleCase(key.slice(key.indexOf(':') + 1))
}

// Top and great games not played for a while. Games already queued on the
// Play list or running right now don't need the reminder; hidden ones were
// dismissed by the user.
export function longNotPlayed(input: {
  tiers: Record<string, Tier>
  played: PlayedGame[]
  backlog: BacklogItem[]
  runningKeys: Set<string>
  hides: ReminderHides
  now: number
  nameOf?: (key: string) => string
}): LongNotPlayedRow[] {
  const { tiers, played, backlog, runningKeys, hides, now, nameOf } = input
  const playedByKey = new Map(played.map(p => [playedKey(p), p]))
  const onPlayList = new Set(backlog.filter(i => listsOf(i).includes('play')).map(i => i.id))

  const rows: LongNotPlayedRow[] = []
  for (const [key, tier] of Object.entries(tiers)) {
    if (tier !== 'top' && tier !== 'great') continue
    if (runningKeys.has(key) || isHidden(hides, key, now)) continue
    const sep = key.indexOf(':')
    const platform = key.slice(0, sep) as Platform
    const p = playedByKey.get(key)
    const gameName = nameFor(key, p, nameOf)
    if (onPlayList.has(backlogId(platform, gameName))) continue
    const lastPlayedAt = p?.lastPlayedAt ?? null
    if (lastPlayedAt && now - lastPlayedAt.getTime() < REMIND_AFTER_DAYS[tier] * DAY) continue
    rows.push({ key, platform, gameName, tier, lastPlayedAt, plays: p?.plays ?? 0, gameUrl: p?.gameUrl ?? null })
  }

  // Longest-forgotten first; games with no known play date go last
  return rows.sort((a, b) =>
    (a.lastPlayedAt?.getTime() ?? Infinity) - (b.lastPlayedAt?.getTime() ?? Infinity)
    || a.gameName.localeCompare(b.gameName))
}

// The games the user said never to suggest again, so they can be taken back
export function hiddenForever(
  hides: ReminderHides,
  played: PlayedGame[],
  nameOf?: (key: string) => string,
): { key: string; name: string }[] {
  const playedByKey = new Map(played.map(p => [playedKey(p), p]))
  return Object.entries(hides)
    .filter(([, until]) => until === 0)
    .map(([key]) => ({ key, name: nameFor(key, playedByKey.get(key), nameOf) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
