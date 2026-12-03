'use client'
import { useEffect, useState } from 'react'

// A hook for the server's copy of something fetched live (see lib/platformSnapshot.ts):
// the same on every device, cheap — one small request shared by everything on the
// page that asks, cached for a minute — instead of the slow live fetch.
const MAX_AGE_MS = 60_000

export interface Snapshot<T> { items: T[]; fetchedAt: string | null }

export function createSnapshotHook<Raw, T>(url: string, revive: (raw: Raw) => T) {
  let cached: { at: number; promise: Promise<Snapshot<T>> } | null = null

  function load(): Promise<Snapshot<T>> {
    if (cached && Date.now() - cached.at < MAX_AGE_MS) return cached.promise
    const promise = Promise.resolve()
      .then(() => fetch(url))
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`Server error ${r.status}`))))
      .then(j => ({ items: ((j?.games ?? []) as Raw[]).map(revive), fetchedAt: (j?.fetchedAt ?? null) as string | null }))
      .catch(() => { cached = null; return { items: [] as T[], fetchedAt: null } })
    cached = { at: Date.now(), promise }
    return promise
  }

  // null until the first answer arrives (or while `enabled` is false: something
  // mounted dozens of times, like a hover card, only asks once it is needed)
  function useSnapshotWithTime(enabled = true): Snapshot<T> | null {
    const [snap, setSnap] = useState<Snapshot<T> | null>(null)
    useEffect(() => {
      if (!enabled) return
      let cancelled = false
      load().then(s => { if (!cancelled) setSnap(s) })
      return () => { cancelled = true }
    }, [enabled])
    return snap
  }

  function useSnapshot(enabled = true): T[] | null {
    return useSnapshotWithTime(enabled)?.items ?? null
  }

  return { useSnapshot, useSnapshotWithTime, reset: () => { cached = null } }
}
