import { Platform } from '../types'
import { getSection, putSection, deleteFromSection } from '../tracking/store'

// Keyed by platform + the name as that platform spells it — no cross-platform
// identity matching (the same person under different usernames on two sites
// is two separate entries here, same as everywhere else in this app that
// reads a name off a scraped page).
export interface OpponentEntry {
  tags: string[]
  // How long this opponent took to respond after my move landed, in
  // seconds — a rolling window (see track.ts), oldest dropped once full.
  responseSamples: number[]
  // Small avatar image URL, when the platform exposes one (see track.ts) —
  // same shape as Game.playerAvatars, just persisted per person instead of
  // per live game so it's available on the Players page too.
  avatarUrl?: string
  // Link to this person's own profile page on the platform, when it needs
  // data (e.g. BGA's numeric id) only available from a live game — same
  // shape as Game.playerProfileUrls. Platforms that link by name alone
  // don't need this; see lib/opponents/stats.ts's externalProfileUrl.
  profileUrl?: string
  // Opted out of the Players roster/stats browsing (see the Players page) —
  // still shown wherever they're actually present in a game (an active
  // GameCard, a finished game's row), since there's no hiding who you're
  // at the table with, just no need to clutter the roster with them.
  hidden?: boolean
}

const MAX_SAMPLES = 20

// Opponents and the response-time watch below are kept in the platform's
// shared tracking hash, see lib/tracking/store.ts
export async function getOpponents(platform: Platform): Promise<Record<string, OpponentEntry>> {
  return getSection<OpponentEntry>(platform, 'opponents')
}

export async function putOpponents(platform: Platform, entries: Record<string, OpponentEntry>): Promise<void> {
  await putSection(platform, 'opponents', entries)
}

export async function setTags(platform: Platform, name: string, tags: string[]): Promise<void> {
  const current = await getOpponents(platform)
  const entry = current[name] ?? { tags: [], responseSamples: [] }
  await putSection(platform, 'opponents', { [name]: { ...entry, tags } })
}

export async function setHidden(platform: Platform, name: string, hidden: boolean): Promise<void> {
  const current = await getOpponents(platform)
  const entry = current[name] ?? { tags: [], responseSamples: [] }
  await putSection(platform, 'opponents', { [name]: { ...entry, hidden } })
}

export async function addResponseSample(platform: Platform, name: string, seconds: number): Promise<void> {
  const current = await getOpponents(platform)
  const entry = current[name] ?? { tags: [], responseSamples: [] }
  const responseSamples = [...entry.responseSamples, seconds].slice(-MAX_SAMPLES)
  await putSection(platform, 'opponents', { [name]: { ...entry, responseSamples } })
}

// Per-game tracking state for response-time detection (see track.ts) — not
// the opponent data itself, just enough to notice a myTurn flip and measure
// how long it took. Separate hash (per platform, keyed by game id) since its
// shape and lifecycle (one entry per *game*, dropped once the game ends)
// are nothing like the OpponentEntry hash above (one entry per *person*,
// kept indefinitely).
export interface GameWatchEntry {
  myTurn: boolean
  since: number          // unix seconds this myTurn value was first observed
  opponentName?: string  // resolved while waiting on them — see track.ts
}

export async function getGameWatch(platform: Platform): Promise<Record<string, GameWatchEntry>> {
  return getSection<GameWatchEntry>(platform, 'responseWatch')
}

export async function putGameWatch(platform: Platform, entries: Record<string, GameWatchEntry>): Promise<void> {
  await putSection(platform, 'responseWatch', entries)
}

export async function deleteGameWatch(platform: Platform, ids: string[]): Promise<void> {
  await deleteFromSection(platform, 'responseWatch', ids)
}
