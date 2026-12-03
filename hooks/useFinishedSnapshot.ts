'use client'
import { useEffect, useState } from 'react'
import { FinishedGame } from '@/lib/types'

// The server's copy of the finished games (see lib/finished/snapshot.ts): the same
// on every device, and cheap — one small request, shared by everything on the page
// that asks, instead of the slow live fetch of every platform.
const MAX_AGE_MS = 60_000
let cached: { at: number; promise: Promise<FinishedGame[]> } | null = null

function load(): Promise<FinishedGame[]> {
  if (cached && Date.now() - cached.at < MAX_AGE_MS) return cached.promise
  const promise = Promise.resolve()
    .then(() => fetch('/api/finished-games/snapshot'))
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`Server error ${r.status}`))))
    .then(j => ((j?.games ?? []) as (Omit<FinishedGame, 'completedAt'> & { completedAt: string })[]).map(g => ({ ...g, completedAt: new Date(g.completedAt) })))
    .catch(() => { cached = null; return [] as FinishedGame[] })
  cached = { at: Date.now(), promise }
  return promise
}

export function resetFinishedSnapshotCache() { cached = null }

// null until the first answer arrives (or while `enabled` is false: something
// mounted dozens of times, like a hover card, only asks once it is needed)
export function useFinishedSnapshot(enabled = true): FinishedGame[] | null {
  const [games, setGames] = useState<FinishedGame[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    load().then(g => { if (!cancelled) setGames(g) })
    return () => { cancelled = true }
  }, [enabled])
  return games
}
