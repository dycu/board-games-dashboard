'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Duel, RatedGame, Tier, rate, withoutGame } from '@/lib/ranking/rating'
import type { DismissedMap } from '@/lib/ranking/suggest'

interface State { tiers: Record<string, Tier>; duels: Duel[]; reviewed: Record<string, Tier>; dismissed: DismissedMap }

async function post(body: object): Promise<void> {
  const res = await fetch('/api/ranking', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Server error ${res.status}`)
}

// Tiers + duel log; `keys` are the playedKey()s of the games to rank. Changes
// show at once and are saved in the background (reloaded from the server if a
// save fails).
export function useRanking(keys: string[]) {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => fetch('/api/ranking')
    .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Server error ${r.status}`); return { tiers: j.tiers ?? {}, duels: j.duels ?? [], reviewed: j.reviewed ?? {}, dismissed: j.dismissed ?? {} } as State })
    .then(s => { setState(s); setError(null) })
    .catch(e => setError(e instanceof Error ? e.message : 'Failed to load ranking')), [])

  useEffect(() => { load() }, [load])

  const save = async (optimistic: (s: State) => State, body: object) => {
    setState(prev => (prev ? optimistic(prev) : prev))
    try { await post(body) } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); load() }
  }

  const setTier = (key: string, tier: Tier | null) => save(s => {
    const tiers = { ...s.tiers }
    if (tier) tiers[key] = tier; else delete tiers[key]
    return { ...s, tiers }
  }, { action: 'tier', key, tier })

  // Marks a game as looked at in a "split this tier" pass (null takes it back)
  const markReviewed = (key: string, tier: Tier | null) => save(s => {
    const reviewed = { ...s.reviewed }
    if (tier) reviewed[key] = tier; else delete reviewed[key]
    return { ...s, reviewed }
  }, { action: 'reviewed', key, tier })

  const duel = (a: string, b: string, winner: string | null) =>
    save(s => ({ ...s, duels: [...s.duels, { a, b, winner }] }), { action: 'duel', a, b, winner })

  // Opinion changed: forget this game's tier and duels so it goes back through
  // the tier pass and the next duels re-place it
  const resetGame = (key: string) => save(s => {
    const tiers = { ...s.tiers }
    delete tiers[key]
    const reviewed = { ...s.reviewed }
    delete reviewed[key]
    const dismissed = { ...s.dismissed }
    delete dismissed[key]
    return { tiers, reviewed, dismissed, duels: withoutGame(s.duels, key) }
  }, { action: 'reset', key })

  // "Not now" on a suggested move: raised again only after more duels (see suggest.ts)
  const dismissSuggestion = (key: string, tier: Tier, seen: number) => save(s => ({ ...s, dismissed: { ...s.dismissed, [key]: { tier, duels: seen } } }), { action: 'dismissed', key, tier, seen })

  // Several duels from one best-of-N answer, saved in one request
  const duels = (ds: Duel[]) => save(s => ({ ...s, duels: [...s.duels, ...ds] }), { action: 'duels', duels: ds })

  const undo = (count = 1) => save(s => ({ ...s, duels: s.duels.slice(0, -count) }), { action: 'undo', count })

  const keySig = keys.join('\n')
  const rated = useMemo<RatedGame[]>(
    () => (state ? rate(keys, state.duels, state.tiers) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, state],
  )
  const byKey = useMemo(() => new Map(rated.map(r => [r.key, r])), [rated])

  return { state, error, rated, byKey, tiers: state?.tiers ?? {}, setTier, markReviewed, dismissSuggestion, duel, duels, undo, resetGame, reload: load }
}
