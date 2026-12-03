'use client'
import { FinishedGame } from '@/lib/types'
import { createSnapshotHook } from './snapshotHook'

// The server's copy of the finished games (see lib/finished/snapshot.ts)
const hook = createSnapshotHook<Omit<FinishedGame, 'completedAt'> & { completedAt: string }, FinishedGame>(
  '/api/finished-games/snapshot',
  g => ({ ...g, completedAt: new Date(g.completedAt) }),
)

export const useFinishedSnapshot = hook.useSnapshot
export const resetFinishedSnapshotCache = hook.reset
