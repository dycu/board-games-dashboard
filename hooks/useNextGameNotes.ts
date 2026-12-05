'use client'
import { useEffect, useMemo, useState } from 'react'
import { useActiveSnapshot } from './useActiveSnapshot'
import { useFinishedSnapshot } from './useFinishedSnapshot'
import { reportNotice } from '@/lib/notify'
import { withoutNextGameLine, type NextGameLine } from '@/lib/notes/lines'
import { collectNextGame, titleKey, type NextGameEntry, type NextGameSource } from '@/lib/notes/nextGame'

// The notes, read once for everything on the page that shows "for the next game"
// lines (a suggestion, a search result, …) instead of once each; kept for a minute
const MAX_AGE_MS = 60_000
// Sent when a note changes here, so the page's own copy of the notes (useNotes)
// reloads and does not show the line that was just taken out
export const NOTES_CHANGED = 'bgd-notes-changed'

let notes: Record<string, string> | null = null
let loadedAt = 0
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())

function load(force = false): Promise<void> {
  if (!force && notes && Date.now() - loadedAt < MAX_AGE_MS) return Promise.resolve()
  if (loading) return loading
  // started inside a promise chain, so a failing fetch is a failed load, not a crash
  loading = Promise.resolve()
    .then(() => fetch('/api/notes'))
    .then(r => r.json())
    .then(json => { if (json?.notes) { notes = json.notes; loadedAt = Date.now(); emit() } })
    .catch(() => {})
    .finally(() => { loading = null })
  return loading
}

export function resetNextGameNotesCache() { notes = null; loadedAt = 0; loading = null }

// The ➜ lines of the notes, by title, and a way to take one out once it is used
export function useNextGameNotes(): {
  forTitle: (platform: string, name: string) => NextGameEntry[]
  markUsed: (entry: NextGameEntry, line: NextGameLine) => Promise<void>
} {
  const [, setVersion] = useState(0)
  const active = useActiveSnapshot()
  const finished = useFinishedSnapshot()

  useEffect(() => {
    const l = () => setVersion(v => v + 1)
    listeners.add(l)
    load()
    return () => { listeners.delete(l) }
  }, [])

  const byTitle = useMemo(() => {
    const sources: NextGameSource[] = [
      ...(active ?? []).map(g => ({ id: g.id, platform: g.platform, gameName: g.gameName, gameType: g.gameType, at: g.lastMoveAt.getTime() })),
      ...(finished ?? []).map(g => ({ id: g.id, platform: g.platform, gameName: g.gameName, gameType: g.gameType, at: g.completedAt.getTime() })),
    ]
    return collectNextGame(notes ?? {}, sources)
    // `notes` is module state: a change to it re-renders through the listener above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, finished, notes])

  const forTitle = (platform: string, name: string) => byTitle.get(titleKey(platform, name)) ?? []

  const markUsed = async (entry: NextGameEntry, line: NextGameLine) => {
    const current = notes?.[entry.noteId]
    if (current === undefined) return
    const text = withoutNextGameLine(current, line)
    // gone at once, the server's copy replaces it when the save returns
    const next = { ...notes }
    if (text.trim()) next[entry.noteId] = text
    else delete next[entry.noteId]
    notes = next
    emit()
    try {
      const res = await fetch('/api/notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: entry.noteId, text }),
      })
      const json = await res.json()
      if (!res.ok || !json.notes) throw new Error(json?.error ?? 'not saved')
      notes = json.notes
      loadedAt = Date.now()
      emit()
      window.dispatchEvent(new Event(NOTES_CHANGED))
    } catch {
      reportNotice('error', "That note didn't update — try again")
      await load(true)
    }
  }

  return { forTitle, markUsed }
}
