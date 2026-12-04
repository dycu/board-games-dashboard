'use client'
import { useCallback, useEffect, useState } from 'react'
import { ReminderHides, SNOOZE_DAYS } from '@/lib/backlog/longNotPlayed'

const DAY = 864e5

type Action = 'snooze' | 'never' | 'restore'

async function fetchHides(): Promise<ReminderHides> {
  try {
    const res = await fetch('/api/reminders')
    if (!res.ok) return {}
    return (await res.json()).hides ?? {}
  } catch {
    // Without the list nothing is hidden, which only means a dismissed game shows again
    return {}
  }
}

// The "Long not played" games the user snoozed or hid for good (see
// app/api/reminders). Changes show at once; the save goes on in the background,
// and if it fails the server's copy is loaded back so the screen doesn't lie.
export function useReminderHides() {
  const [hides, setHides] = useState<ReminderHides | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchHides().then(h => { if (!cancelled) setHides(h) })
    return () => { cancelled = true }
  }, [])

  const send = useCallback((action: Action, key: string) => {
    setHides(prev => {
      const next = { ...(prev ?? {}) }
      if (action === 'restore') delete next[key]
      else next[key] = action === 'never' ? 0 : Date.now() + SNOOZE_DAYS * DAY
      return next
    })
    fetch('/api/reminders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, key }) })
      .then(res => { if (!res.ok) throw new Error(`Server error ${res.status}`) })
      .catch(() => fetchHides().then(setHides))
  }, [])

  const snooze = useCallback((key: string) => send('snooze', key), [send])
  const never = useCallback((key: string) => send('never', key), [send])
  const restore = useCallback((key: string) => send('restore', key), [send])

  return { hides, snooze, never, restore }
}
