'use client'
import { Game } from '@/lib/types'
import { createSnapshotHook } from './snapshotHook'

// The server's copy of the active games (see lib/games/snapshot.ts): for the
// counts and names other pages need ("2 running"), the same on every device. The
// dashboard's own list still shows its live data.
const hook = createSnapshotHook<Omit<Game, 'lastMoveAt'> & { lastMoveAt: string }, Game>(
  '/api/games/snapshot',
  g => ({ ...g, lastMoveAt: new Date(g.lastMoveAt) }),
)

export const useActiveSnapshot = hook.useSnapshot
export const useActiveSnapshotWithTime = hook.useSnapshotWithTime
export const resetActiveSnapshotCache = hook.reset
