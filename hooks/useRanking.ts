'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Duel, RatedGame, Tier, rate, withoutGame } from '@/lib/ranking/rating'
import type { DismissedMap } from '@/lib/ranking/suggest'
import type { TierChange } from '@/lib/ranking/moves'

interface State { tiers: Record<string, Tier>; duels: Duel[]; dismissed: DismissedMap; tierLog: TierChange[] }

async function post(body: object): Promise<void> {
  const res = await fetch('/api/ranking', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Server error ${res.status}`)
}

// Tiers + duel log; `keys` are the playedKey()s of the games to rank. Changes
// show at once and are saved in the background (reloaded from the server if a
// save fails).
// `enabled` false: nothing is fetched (a page that only sometimes needs the ranking)
export function useRanking(keys: string[], enabled = true) {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => fetch('/api/ranking')
    .then(async r => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Server error ${r.status}`); return { tiers: j.tiers ?? {}, duels: j.duels ?? [], dismissed: j.dismissed ?? {}, tierLog: j.tierLog ?? [] } as State })
    .then(s => { setState(s); setError(null) })
    .catch(e => setError(e instanceof Error ? e.message : 'Failed to load ranking')), [])

  useEffect(() => { if (enabled) load() }, [load, enabled])

  const save = async (optimistic: (s: State) => State, body: object) => {
    setState(prev => (prev ? optimistic(prev) : prev))
    try { await post(body) } catch (e) { setError(e instanceof Error ? e.message : 'Save failed'); load() }
  }

  const setTier = (key: string, tier: Tier | null) => save(s => {
    const tiers = { ...s.tiers }
    const from = tiers[key] ?? null
    if (tier) tiers[key] = tier; else delete tiers[key]
    // the server logs the change too; this keeps the history current until the next load
    const tierLog = from === tier ? s.tierLog : [...s.tierLog, { key, from, to: tier, after: s.duels.length, at: Date.now() }]
    return { ...s, tiers, tierLog }
  }, { action: 'tier', key, tier })

  const duel = (a: string, b: string, winner: string | null) =>
    save(s => ({ ...s, duels: [...s.duels, { a, b, winner }] }), { action: 'duel', a, b, winner })

  // Opinion changed: forget this game's tier and duels so it goes back through
  // the tier pass and the next duels re-place it
  const resetGame = (key: string) => save(s => {
    const tiers = { ...s.tiers }
    const from = tiers[key] ?? null
    delete tiers[key]
    const dismissed = { ...s.dismissed }
    delete dismissed[key]
    const duels = withoutGame(s.duels, key)
    const tierLog = from === null ? s.tierLog : [...s.tierLog, { key, from, to: null, after: duels.length, at: Date.now() }]
    return { tiers, dismissed, duels, tierLog }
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

  return { state, error, rated, byKey, tiers: state?.tiers ?? {}, setTier, dismissSuggestion, duel, duels, undo, resetGame, reload: load }
}
