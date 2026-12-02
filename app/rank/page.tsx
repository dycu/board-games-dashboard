'use client'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { PLATFORM_SHORT_LABELS } from '@/lib/types'
import { playedKey, PlayedGame } from '@/lib/backlog/played'
import { Tier, TIERS, TIER_LABELS, tierAbove, nextPair, nextGroup, recheckWeight } from '@/lib/ranking/rating'
import { splitQueue } from '@/lib/ranking/split'
import { suggestMoves, boundaryPair, Suggestion } from '@/lib/ranking/suggest'
import { usePlayedGames } from '@/hooks/usePlayedGames'
import { useRanking } from '@/hooks/useRanking'
import { tierReliability, reliabilityLabel, TIER_TARGET } from '@/lib/ranking/reliability'
import TopNav from '@/components/TopNav'
import TierBadge from '@/components/TierBadge'
import Pagination, { usePagination } from '@/components/Pagination'

// New games are first placed in any tier, best first. Top picks can also be
// reached later, by splitting a tier (see "Pick your top picks" below)
const FIRST_TIERS: Tier[] = TIERS
const CONFIDENCE_DOTS = { low: '●○○', medium: '●●○', high: '●●●' } as const
const GROUP_SIZE = 4
const PREFS_KEY = 'rank-duel-prefs'

const btn = 'text-sm px-4 py-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)] transition-colors disabled:opacity-40'
const chip = (active: boolean) => `text-xs px-2.5 py-0.5 rounded-full font-medium transition-colors
  ${active ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`

type DuelStyle = 'pairs' | 'group' | 'boundary'

// Which tier the duels work on, how they are asked, and which boundary is being
// tested are remembered between visits
function readPrefs(): { focus: Tier | 'all'; style: DuelStyle; boundary: Tier } {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')
    const style: DuelStyle = p.style === 'boundary' || p.style === 'group' || p.style === 'pairs' ? p.style : p.group === true ? 'group' : 'pairs'
    return {
      focus: p.focus === 'all' || (TIERS as string[]).includes(p.focus) ? p.focus : 'all',
      style,
      boundary: (TIERS as string[]).includes(p.boundary) ? p.boundary : 'great',
    }
  } catch {
    return { focus: 'all', style: 'pairs', boundary: 'great' }
  }
}

// Why a move is suggested, in words
function reasonText(s: Suggestion, name: (k: string) => string): string {
  const parts: string[] = []
  if (s.within) {
    parts.push(`${s.kind === 'promote' ? 'top' : 'bottom'} of ${TIER_LABELS[s.from]} (#${s.within.rank} of ${s.within.size}), won ${Math.round(s.within.wins)} of ${s.within.total} duels there`)
  }
  if (s.boundary) {
    const n = s.boundary.for.length + s.boundary.against.length
    const who = s.boundary.for.slice(0, 3).map(name).join(', ')
    parts.push(s.kind === 'promote'
      ? `beat ${s.boundary.for.length} of ${n} ${TIER_LABELS[s.to]} games it was matched against (${who})`
      : `lost to ${s.boundary.for.length} of ${n} ${TIER_LABELS[s.to]} games it was matched against (${who})`)
  }
  return parts.join('; ')
}

export default function RankPage() {
  const { games, loading } = usePlayedGames()
  const byKey = useMemo(() => new Map(games.map(g => [playedKey(g), g])), [games])
  const keys = useMemo(() => games.map(playedKey), [games])
  const keySig = keys.join('|')
  const ranking = useRanking(keys)
  const [pairSeed, setPairSeed] = useState(0)
  const workRef = useRef<HTMLDivElement>(null) // the duel / first-sort column, brought into view by "Work on this"
  const [confirmReset, setConfirmReset] = useState<string | null>(null)
  const [mode, setMode] = useState<'duels' | 'split'>('duels')
  const [focus, setFocus] = useState<Tier | 'all'>(() => readPrefs().focus)
  const [style, setStyle] = useState<DuelStyle>(() => readPrefs().style)
  const [boundary, setBoundary] = useState<Tier>(() => readPrefs().boundary)
  const [showAllSuggestions, setShowAllSuggestions] = useState(false)
  const groupMode = style === 'group'
  const [undoStack, setUndoStack] = useState<number[]>([]) // how many duels each answer recorded
  const [splitTier, setSplitTier] = useState<Tier>('great')
  const [lastSplit, setLastSplit] = useState<{ key: string; promotedFrom?: Tier } | null>(null)
  const [pinned, setPinned] = useState<string | null>(null) // a game brought back by Undo, shown first again
  const [tierFilter, setTierFilter] = useState<Tier | 'all'>('all')

  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ focus, style, boundary })) } catch { /* storage unavailable */ }
  }, [focus, style, boundary])

  const tiers = ranking.state?.tiers ?? {}
  const reviewed = ranking.state?.reviewed ?? {}
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ranking.rated.length }
    for (const r of ranking.rated) if (r.tier) c[r.tier] = (c[r.tier] ?? 0) + 1
    return c
  }, [ranking.rated])
  const untiered = games.filter(g => !tiers[playedKey(g)]).sort((a, b) => a.gameName.localeCompare(b.gameName))

  // The games the duels work on: everything, or just one tier
  const focusKeys = useMemo(
    () => keys.filter(k => focus === 'all' || ranking.state?.tiers[k] === focus),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, focus, ranking.state?.tiers],
  )

  // Duels start once every game has a tier. `pairSeed` re-picks after a skip
  // without touching the log; the pick is otherwise a function of the log.
  const ready = !!ranking.state && untiered.length === 0
  const pair = useMemo(
    () => (ready && !groupMode ? nextPair(focusKeys, ranking.state!.duels, ranking.state!.tiers) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusKeys, ranking.state?.duels, ready, groupMode, pairSeed],
  )
  const group = useMemo(
    () => (ready && groupMode ? nextGroup(focusKeys, ranking.state!.duels, ranking.state!.tiers, GROUP_SIZE) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusKeys, ranking.state?.duels, ready, groupMode, pairSeed],
  )
  const duelCount = ranking.state?.duels.length ?? 0

  // "Work on this" on a tier: duels from just that tier, shown right away. The
  // boundary style ignores the tier focus, so it switches to pairs.
  const workOn = (t: Tier) => {
    setFocus(t)
    setMode('duels')
    if (style === 'boundary') setStyle('pairs')
    setPairSeed(s => s + 1)
    workRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }
  // Games nudged after a play that this duel is re-checking
  const rechecking = useMemo(() => {
    const pending = recheckWeight(ranking.state?.duels ?? [])
    return (group ?? pair ?? []).filter(k => pending.has(k)).map(k => byKey.get(k)?.gameName).filter((n): n is string => !!n)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, pair, ranking.state?.duels])

  // A boundary duel: the best of a tier against the weakest of the tier above it
  const boundaryOptions = TIERS.filter(t => {
    const up = tierAbove(t)
    return !!up && (counts[t] ?? 0) >= 1 && (counts[up] ?? 0) >= 1
  })
  const boundaryTier = boundaryOptions.includes(boundary) ? boundary : boundaryOptions[0]
  const bPair = useMemo(() => {
    if (!ready || style !== 'boundary' || !boundaryTier) return null
    const above = tierAbove(boundaryTier)!
    return boundaryPair(keys.filter(k => tiers[k] === boundaryTier), keys.filter(k => tiers[k] === above), ranking.state!.duels)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig, ranking.state?.duels, ready, style, boundaryTier, pairSeed])

  // How settled the order inside each tier is — two random halves of that tier's
  // own duels, ranked separately and compared. Deferred, so answering stays snappy.
  const deferredDuels = useDeferredValue(ranking.state?.duels)
  const tierStats = useMemo(() => {
    if (!deferredDuels) return null
    const out = {} as Record<Tier, ReturnType<typeof tierReliability>>
    for (const t of TIERS) out[t] = tierReliability(keys.filter(k => tiers[k] === t), deferredDuels)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig, tiers, deferredDuels])

  // Moves the app proposes from the duel results; nothing moves until one is accepted
  const suggestions = useMemo(
    () => (deferredDuels ? suggestMoves(keys, deferredDuels, tiers, ranking.state?.dismissed) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, tiers, deferredDuels, ranking.state?.dismissed],
  )

  const answerPair = (a: string, b: string, winner: string | null) => {
    ranking.duel(a, b, winner)
    setUndoStack(s => [...s, 1])
  }
  const answerGroup = (winner: string) => {
    const losers = group!.filter(k => k !== winner)
    ranking.duels(losers.map(l => ({ a: winner, b: l, winner })))
    setUndoStack(s => [...s, losers.length])
  }
  const undoAnswer = () => {
    ranking.undo(undoStack[undoStack.length - 1] ?? 1)
    setUndoStack(s => s.slice(0, -1))
  }

  // "Pick your top picks": go through one tier's games, promoting the ones that
  // belong a step up. Reviewed games are remembered, so a pass can be resumed.
  const orderedKeys = useMemo(() => ranking.rated.map(r => r.key), [ranking.rated])
  const queue = useMemo(() => {
    const q = splitQueue(splitTier, orderedKeys, tiers, reviewed)
    return pinned && tiers[pinned] === splitTier ? [pinned, ...q.filter(k => k !== pinned)] : q
  }, [splitTier, orderedKeys, tiers, reviewed, pinned])
  const target = tierAbove(splitTier)
  const current = queue[0]

  const promote = () => {
    if (!current || !target) return
    ranking.setTier(current, target)
    setLastSplit({ key: current, promotedFrom: splitTier })
    setPinned(null)
  }
  const keepHere = () => {
    if (!current) return
    ranking.markReviewed(current, splitTier)
    setLastSplit({ key: current })
    setPinned(null)
  }
  const undoSplit = () => {
    if (!lastSplit) return
    if (lastSplit.promotedFrom) ranking.setTier(lastSplit.key, lastSplit.promotedFrom)
    else ranking.markReviewed(lastSplit.key, null)
    setPinned(lastSplit.key)
    setLastSplit(null)
  }

  // Keys for working through a pass quickly: ↑ or P promotes, → or K keeps, Z undoes
  useEffect(() => {
    if (mode !== 'split') return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement | null)?.closest?.('input, select, textarea')) return
      const k = e.key.toLowerCase()
      if (k === 'arrowup' || k === 'p') { e.preventDefault(); promote() }
      else if (k === 'arrowright' || k === 'k') { e.preventDefault(); keepHere() }
      else if (k === 'z') { e.preventDefault(); undoSplit() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const shown = useMemo(() => (tierFilter === 'all' ? ranking.rated : ranking.rated.filter(r => r.tier === tierFilter)), [ranking.rated, tierFilter])
  const paging = usePagination(shown, 50, tierFilter)

  const name = (k: string) => byKey.get(k)?.gameName ?? k
  const label = (g: PlayedGame) => `${g.gameName} · ${PLATFORM_SHORT_LABELS[g.platform]}`

  // One line per tier: how many games, how settled, and what it would take
  const statusText = (t: Tier): string => {
    const r = tierStats?.[t]
    const n = counts[t] ?? 0
    if (!r) return n === 0 ? 'no games yet' : `${n} game${n === 1 ? '' : 's'}`
    if (r.value === null) return `${r.games} games · ${r.duels} of about ${r.readingAt} duels before it can be measured`
    const level = `${r.games} games · reliability ${r.value.toFixed(2)} (${reliabilityLabel(r.value)})`
    if (r.value >= TIER_TARGET) return `${level} · good enough`
    if (r.duelsNeeded > 8 * r.games) return `${level} · many more duels to reach ${TIER_TARGET}`
    return `${level} · about ${r.duelsNeeded} more duels (≈ ${Math.ceil(r.duelsNeeded / (GROUP_SIZE - 1))} best-of-4 clicks) to reach ${TIER_TARGET}`
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={<span className="hidden sm:inline">{games.length} played · {duelCount} duels</span>} />
      <div className="flex-1 overflow-y-auto p-5 max-w-6xl mx-auto w-full">
        {ranking.error && <p className="mb-3 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">⚠ {ranking.error}</p>}
        {(loading || !ranking.state) ? (
          <p className="text-sm text-[var(--text-tertiary)] text-center py-8">Loading…</p>
        ) : (
          /* Two columns from lg up: the duels (or the first rough sort) stay in
             view on the left while the tier overview, suggestions and the long
             ranking scroll on the right. On a phone the work comes first. */
          <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2 lg:items-start">
            <div ref={workRef} className="min-w-0 lg:sticky lg:top-0 scroll-mt-2">
              {untiered.length > 0 ? (
          <section className="mb-8">
            <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">First, a rough sort ({untiered.length} left)</h2>
            <p className="text-xs text-[var(--text-tertiary)] mb-3">How do you feel about it overall? This only gets games roughly into place; the duels sort out the rest.</p>
            <p className="text-lg text-[var(--text-primary)] mb-3" data-testid="tier-game">{label(untiered[0])}</p>
            <div className="flex gap-2">
              {FIRST_TIERS.map(t => (
                <button key={t} className={btn} onClick={() => ranking.setTier(playedKey(untiered[0]), t)}>{TIER_LABELS[t]}</button>
              ))}
            </div>
          </section>
              ) : (
            <section>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <button className={chip(mode === 'duels')} onClick={() => setMode('duels')} aria-pressed={mode === 'duels'}>Duels</button>
                <button className={chip(mode === 'split')} onClick={() => setMode('split')} aria-pressed={mode === 'split'}>Pick your top picks</button>
              </div>

              {mode === 'duels' ? (
                <>
                  <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--text-secondary)]">
                    {style === 'boundary' ? (
                      boundaryTier && (
                        <label className="flex items-center gap-1.5">
                          Between
                          <select
                            value={boundaryTier}
                            onChange={e => setBoundary(e.target.value as Tier)}
                            aria-label="Boundary to test"
                            className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-sm text-[var(--text-primary)]"
                          >
                            {boundaryOptions.map(t => <option key={t} value={t}>{TIER_LABELS[t]} vs {TIER_LABELS[tierAbove(t)!]}</option>)}
                          </select>
                        </label>
                      )
                    ) : (
                      <label className="flex items-center gap-1.5">
                        Work on
                        <select
                          value={focus}
                          onChange={e => setFocus(e.target.value as Tier | 'all')}
                          aria-label="Tier to work on"
                          className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-sm text-[var(--text-primary)]"
                        >
                          <option value="all">All tiers</option>
                          {TIERS.map(t => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}
                        </select>
                      </label>
                    )}
                    <span className="flex items-center gap-1.5" role="group" aria-label="Duel style">
                      <button className={chip(style === 'pairs')} aria-pressed={style === 'pairs'} onClick={() => setStyle('pairs')}>Pairs</button>
                      <button className={chip(style === 'group')} aria-pressed={style === 'group'} onClick={() => setStyle('group')}>Best of {GROUP_SIZE}</button>
                      <button className={chip(style === 'boundary')} aria-pressed={style === 'boundary'} onClick={() => setStyle('boundary')} title="Test whether a game belongs in the tier above, or an upper game in the one below">Boundary</button>
                    </span>
                  </div>

                  <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">{groupMode ? 'Which is your favourite?' : 'Which do you prefer?'}</h2>
                  <p className="text-xs text-[var(--text-tertiary)] mb-3">
                    {style === 'boundary' && boundaryTier
                      ? `The best of ${TIER_LABELS[boundaryTier]} against the weakest of ${TIER_LABELS[tierAbove(boundaryTier)!]}. If the ${TIER_LABELS[boundaryTier]} game keeps winning, it is suggested for a move up; if the other keeps losing, down.`
                      : 'Duels compare games within the same tier; a higher tier always ranks above a lower one.'}
                  </p>

                  {style === 'boundary' ? (
                    !boundaryTier ? (
                      <p className="text-sm text-[var(--text-tertiary)]">Boundary duels need games in two neighbouring tiers.</p>
                    ) : bPair ? (
                      <div className="flex flex-col gap-2" data-testid="boundary-duel">
                        <div className="flex flex-col sm:flex-row gap-2">
                          {bPair.map(k => (
                            <button key={k} className={`${btn} flex-1 py-6 text-base`} onClick={() => answerPair(bPair[0], bPair[1], k)}>
                              <span className="block">{label(byKey.get(k)!)}</span>
                              <span className="mt-1 block text-[11px] text-[var(--text-tertiary)]">{TIER_LABELS[tiers[k]]}</span>
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-2 text-xs">
                          <button className={btn} onClick={() => answerPair(bPair[0], bPair[1], null)}>Can&apos;t choose (tie)</button>
                          <button className={btn} onClick={() => setPairSeed(s => s + 1)}>Skip</button>
                          <button className={`${btn} ml-auto`} disabled={duelCount === 0} onClick={undoAnswer}>Undo last</button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-[var(--text-tertiary)]">Nothing to compare across this boundary yet.</p>
                    )
                  ) : groupMode ? (
                    group ? (
                      <div className="flex flex-col gap-2" data-testid="group-duel">
                        {rechecking.length > 0 && (
                        <p className="text-xs text-[var(--text-tertiary)]" data-testid="recheck-note">↻ Re-checking {rechecking.join(', ')} after your last play</p>
                      )}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {group.map(k => (
                            <button key={k} className={`${btn} py-5 text-base`} onClick={() => answerGroup(k)}>
                              {label(byKey.get(k)!)}
                            </button>
                          ))}
                        </div>
                        <div className="flex gap-2 text-xs">
                          <button className={btn} onClick={() => setPairSeed(s => s + 1)}>Skip</button>
                          <button className={`${btn} ml-auto`} disabled={duelCount === 0} onClick={undoAnswer}>Undo last</button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-[var(--text-tertiary)]">Best of {GROUP_SIZE} needs at least 3 games in the tier; try Pairs, or another tier.</p>
                    )
                  ) : pair ? (
                    <div className="flex flex-col gap-2">
                      {rechecking.length > 0 && (
                        <p className="text-xs text-[var(--text-tertiary)]" data-testid="recheck-note">↻ Re-checking {rechecking.join(', ')} after your last play</p>
                      )}
<div className="flex flex-col sm:flex-row gap-2">
                        {pair.map(k => (
                          <button key={k} className={`${btn} flex-1 py-6 text-base`} onClick={() => answerPair(pair[0], pair[1], k)}>
                            {label(byKey.get(k)!)}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2 text-xs">
                        <button className={btn} onClick={() => answerPair(pair[0], pair[1], null)}>Can&apos;t choose (tie)</button>
                        <button className={btn} onClick={() => setPairSeed(s => s + 1)}>Skip</button>
                        <button className={`${btn} ml-auto`} disabled={duelCount === 0} onClick={undoAnswer}>Undo last</button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--text-tertiary)]">Nothing to compare in {focus === 'all' ? 'the list' : TIER_LABELS[focus]} yet.</p>
                  )}
                </>
              ) : (
                <div data-testid="split-pass">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-medium text-[var(--text-primary)]">Which of your</h2>
                    <select
                      value={splitTier}
                      onChange={e => { setSplitTier(e.target.value as Tier); setPinned(null); setLastSplit(null) }}
                      aria-label="Tier to go through"
                      className="text-sm rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[var(--text-primary)]"
                    >
                      {TIERS.filter(t => tierAbove(t)).map(t => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}
                    </select>
                    <h2 className="text-sm font-medium text-[var(--text-primary)]">games belong in {target ? TIER_LABELS[target] : ''}?</h2>
                  </div>
                  <p className="text-xs text-[var(--text-tertiary)] mb-3">One tap per game, best first. You can do this in short bursts: reviewed games are remembered. Keys: ↑ promote · → keep · Z undo.</p>
                  {current ? (
                    <>
                      <p className="text-xs text-[var(--text-tertiary)] mb-1">{queue.length} left in {TIER_LABELS[splitTier]}</p>
                      <p className="text-lg text-[var(--text-primary)] mb-3" data-testid="split-game">{label(byKey.get(current)!)}</p>
                      <div className="flex flex-wrap gap-2">
                        <button className={btn} onClick={promote}>⬆ Move to {target ? TIER_LABELS[target] : ''}</button>
                        <button className={btn} onClick={keepHere}>Keep in {TIER_LABELS[splitTier]}</button>
                        <button className={`${btn} ml-auto`} disabled={!lastSplit} onClick={undoSplit}>Undo last</button>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-[var(--text-tertiary)]">
                      Everything in {TIER_LABELS[splitTier]} has been looked at. A game can still be moved any time from the ranking below.
                      {lastSplit && <button className="ml-2 underline" onClick={undoSplit}>Undo last</button>}
                    </p>
                  )}
                </div>
              )}
            </section>
              )}
            </div>
            <div className="min-w-0 flex flex-col gap-6">
              {untiered.length === 0 && (
                <>
            <section data-testid="tier-status" aria-label="Where each tier stands">
              <h2 className="text-sm font-medium text-[var(--text-primary)] mb-2">Where each tier stands</h2>
              <ul className="flex flex-col gap-1.5">
                {TIERS.map(t => (
                  <li key={t} className={`flex flex-wrap items-center gap-2 rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs ${mode === 'duels' && focus === t && style !== 'boundary' ? 'ring-2 ring-[var(--accent)]' : ''}`}>
                    <TierBadge tier={t} />
                    <span className="min-w-0 flex-1 text-[var(--text-secondary)]" data-testid={`status-${t}`}>{statusText(t)}</span>
                    {(counts[t] ?? 0) >= 3 && (
                      <button
                        className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)]"
                        onClick={() => workOn(t)}
                        aria-label={`Work on ${TIER_LABELS[t]}`}
                        aria-pressed={mode === 'duels' && focus === t && style !== 'boundary'}
                      >
                        {mode === 'duels' && focus === t && style !== 'boundary' ? 'Working on this ✓' : 'Work on this'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {suggestions.length > 0 && (
              <section data-testid="suggestions" aria-label="Suggested moves">
                <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">Suggested moves · {suggestions.length}</h2>
                <p className="text-xs text-[var(--text-tertiary)] mb-2">From your duels. Nothing moves until you accept; &ldquo;Not now&rdquo; hides a suggestion until there is more evidence.</p>
                <ul className="flex flex-col gap-1.5">
                  {(showAllSuggestions ? suggestions : suggestions.slice(0, 5)).map(s => (
                    <li key={s.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-[var(--text-primary)]">{name(s.key)}</span>
                          <TierBadge tier={s.from} />
                          <span aria-hidden="true">{s.kind === 'promote' ? '↑' : '↓'}</span>
                          <TierBadge tier={s.to} />
                        </div>
                        <p className="text-[11px] text-[var(--text-tertiary)]">{reasonText(s, name)}</p>
                      </div>
                      <button
                        className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-muted)] px-2 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)]"
                        aria-label={`Move ${name(s.key)} to ${TIER_LABELS[s.to]}`}
                        onClick={() => ranking.setTier(s.key, s.to)}
                      >
                        Move to {TIER_LABELS[s.to]}
                      </button>
                      <button
                        className="shrink-0 px-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        aria-label={`Not now for ${name(s.key)}`}
                        onClick={() => ranking.dismissSuggestion(s.key, s.from, s.duels)}
                      >
                        Not now
                      </button>
                    </li>
                  ))}
                </ul>
                {suggestions.length > 5 && (
                  <button className="mt-2 text-xs text-[var(--text-secondary)] underline" onClick={() => setShowAllSuggestions(v => !v)}>
                    {showAllSuggestions ? 'Show fewer' : `Show all ${suggestions.length}`}
                  </button>
                )}
              </section>
            )}

                </>
              )}
              {ranking.rated.length > 0 && (
          <section>
            <h2 className="text-sm font-medium text-[var(--text-primary)] mb-2">Ranking</h2>
            <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Filter by tier">
              <button className={chip(tierFilter === 'all')} aria-pressed={tierFilter === 'all'} onClick={() => setTierFilter('all')}>All {counts.all}</button>
              {TIERS.map(t => (
                <button key={t} className={chip(tierFilter === t)} aria-pressed={tierFilter === t} onClick={() => setTierFilter(t)}>{TIER_LABELS[t]} {counts[t] ?? 0}</button>
              ))}
            </div>
            <ol className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {paging.pageItems.map(r => (
                <li key={r.key} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-7 text-right text-[var(--text-tertiary)]">{r.rank}</span>
                  <span className="flex-1 truncate text-[var(--text-primary)]">{name(r.key)}</span>
                  {r.tier && <TierBadge tier={r.tier} gameName={name(r.key)} onChange={t => ranking.setTier(r.key, t)} />}
                  <span className="text-xs text-[var(--text-tertiary)]" title={`${r.duels} duels`}>{CONFIDENCE_DOTS[r.confidence]}</span>
                  <span className="w-10 text-right font-medium text-[var(--text-primary)]">{r.score.toFixed(1)}</span>
                  {confirmReset === r.key ? (
                    <span className="flex gap-1 text-xs">
                      <button className="px-2 py-0.5 rounded border border-[var(--border-default)] text-[var(--text-primary)]" onClick={() => { ranking.resetGame(r.key); setConfirmReset(null) }}>Forget its duels</button>
                      <button className="px-2 py-0.5 text-[var(--text-tertiary)]" onClick={() => setConfirmReset(null)}>Cancel</button>
                    </span>
                  ) : (
                    <button
                      className="text-xs px-2 py-0.5 rounded border border-transparent text-[var(--text-tertiary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
                      title="Changed your mind? Forget this game's tier and duels and place it again"
                      aria-label={`Re-rank ${name(r.key)}`}
                      onClick={() => setConfirmReset(r.key)}
                    >
                      ↺ Re-rank
                    </button>
                  )}
                </li>
              ))}
            </ol>
            <Pagination pagination={paging} label="Ranking" className="mt-3" />
          </section>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
