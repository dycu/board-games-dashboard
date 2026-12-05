import type { Game, Platform } from '../types'
import { platformSnapshot } from '../platformSnapshot'
import { startedBetween } from '../startedGames/diff'
import { recordStartedGames } from '../startedGames/store'

// The active games as last fetched from each platform (see platformSnapshot.ts).
// Refreshed on every dashboard fetch; a platform with no games left is saved as
// empty, one that failed that round keeps its earlier games.
const store = platformSnapshot<Game>('games:v1:snapshot')

// Saving is also when a game that started is noticed: a platform whose games
// changed is compared with what was saved before (see lib/startedGames).
// Recording is best-effort — it must never fail the save itself.
export const saveActiveSnapshots = (byPlatform: Partial<Record<Platform, Game[]>>) =>
  store.saveMany(byPlatform, Date.now(), async changes => {
    const started = changes.flatMap(c => startedBetween(c.previous, c.next, c.at, c.previousAt))
    await recordStartedGames(started).catch(() => {})
  })

export interface ActiveSnapshot { games: (Omit<Game, 'lastMoveAt'> & { lastMoveAt: string })[]; fetchedAt: string | null }

export async function getActiveSnapshot(): Promise<ActiveSnapshot> {
  const { items, fetchedAt } = await store.get()
  return { games: items as unknown as ActiveSnapshot['games'], fetchedAt }
}
