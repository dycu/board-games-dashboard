'use client'
import { useCallback, useEffect, useState } from 'react'
import type { Reaction } from '@/lib/ranking/rating'

// What I already said about each finished game (−, +, ++), by the game's id
// ("bga:123"), so a list of finished games can show which ones are rated.
export function useReactions() {
  const [reactions, setReactions] = useState<Record<string, Reaction>>({})
  const reload = useCallback(() => fetch('/api/ranking?only=reactions')
    .then(r => r.json())
    .then(j => setReactions(j?.reactions ?? {}))
    .catch(() => { /* the buttons just stay as for an unrated game */ }), [])
  useEffect(() => { reload() }, [reload])
  return { reactions, reload }
}
