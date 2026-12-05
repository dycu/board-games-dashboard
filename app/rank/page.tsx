'use client'
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { PLATFORM_SHORT_LABELS } from '@/lib/types'
import { playedKey, PlayedGame } from '@/lib/backlog/played'
import { Tier, TIERS, TIER_LABELS, tierAbove, tierBelow, nextPair, nextGroup, recheckWeight, Band, RatedGame } from '@/lib/ranking/rating'
import { suggestMoves, testCandidates, moveStatus, boundaryPair, Suggestion } from '@/lib/ranking/suggest'
import { usePlayedGames } from '@/hooks/usePlayedGames'
import { useRanking } from '@/hooks/useRanking'
import { recentMoves, MoveEvent, MovedGame } from '@/lib/ranking/moves'
import { formatTimeAgo } from '@/lib/connectors/utils'
import { tierReliability, reliabilityLabel, TIER_TARGET } from '@/lib/ranking/reliability'
import TopNav from '@/components/TopNav'
import TierBadge from '@/components/TierBadge'
import Pagination, { usePagination } from '@/components/Pagination'

// New games are first placed in any tier, best first
const FIRST_TIERS: Tier[] = TIERS
const CONFIDENCE_DOTS = { low: '●○○', medium: '●●○', high: '●●●' } as const
const GROUP_SIZE = 4
const RANK_PAGE_SIZE = 50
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

function moveTitle(m: MoveEvent, name: (k: string) => string): string {
  if (m.kind === 'tier' && m.tierChange) {
    const { from, to } = m.tierChange
    const when = m.at ? ` · ${formatTimeAgo(new Date(m.at))}` : ''
    const what = to === null ? `tier removed (was ${TIER_LABELS[from!]})`
      : from === null ? `placed in ${TIER_LABELS[to]}`
        : `${TIERS.indexOf(to) < TIERS.indexOf(from) ? 'moved up' : 'moved down'} from ${TIER_LABELS[from]} to ${TIER_LABELS[to]}`
    return `${name(m.winner!)}: ${what}${when}`
  }
  const others = m.others.map(name).join(', ')
  if (m.kind === 'nudge') return `Nudge after a play: ${name(m.winner!)} (set against ${others})`
  if (m.kind === 'tie') return `Tie: ${name(m.winner!)} and ${others}`
  return `${name(m.winner!)} beat ${others}`
}

// "Echo ▲ place 3 → 2 · ★ 6.4 → 8.2": the move between places and the score before and after
function MovedGameLine({ g, name, tier }: { g: MovedGame; name: string; tier?: Tier }) {
  const up = g.rankChange > 0
  const color = up ? 'text-green-600' : g.rankChange < 0 ? 'text-red-500' : 'text-[var(--text-tertiary)]'
  const band = g.bandAfter !== null ? `place ${g.bandAfter}` : ''
  let move: React.ReactNode
  if (g.rankBefore === null) move = <span className="text-[var(--text-secondary)]">new{band && ` · ${band}`}</span>
  else if (g.noise) {
    move = (
      <span className="text-[var(--text-tertiary)]" title="Its rank changed, but only within its own place: the duels can't tell those ranks apart, so nothing really moved">
        same place{band && ` (${g.bandAfter})`}
      </span>
    )
  } else if (g.rankChange === 0) move = <span className={color}>no move{band && ` · ${band}`}</span>
  else if (g.bandBefore !== null && g.bandAfter !== null) move = <span className={color}>{up ? '▲' : '▼'} place {g.bandBefore} → {g.bandAfter}</span>
  else move = <span className={color}>{up ? '▲' : '▼'} {band || 'moved'}</span>
  return (
    <span className="whitespace-nowrap" data-testid="moved-game">
      <b className="text-[var(--text-primary)]">{name}</b>{' '}
      {tier && <><TierBadge tier={tier} />{' '}</>}
      {move}
      {' · '}
      {g.scoreBefore === null || g.scoreBefore === g.scoreAfter ? `★ ${g.scoreAfter.toFixed(1)}` : `★ ${g.scoreBefore.toFixed(1)} → ${g.scoreAfter.toFixed(1)}`}
    </span>
  )
}

// The page of the ranking as groups: one per place (games the duels can't tell
// apart, in no meaningful order, so alphabetical), plus a group of games with no duels yet
interface RankGroup { id: string; tier?: Tier; band?: Band; games: RatedGame[] }
function groupRated(items: RatedGame[], name: (k: string) => string): RankGroup[] {
  const out: RankGroup[] = []
  for (const r of items) {
    const id = `${r.tier ?? 'none'}:${r.band?.index ?? 'none'}`
    const last = out[out.length - 1]
    if (last && last.id === id) last.games.push(r)
    else out.push({ id, tier: r.tier, band: r.band, games: [r] })
  }
  for (const g of out) g.games.sort((x, y) => name(x.key).localeCompare(name(y.key)))
  return out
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
  const [focus, setFocus] = useState<Tier | 'all'>(() => readPrefs().focus)
  const [style, setStyle] = useState<DuelStyle>(() => readPrefs().style)
  const [boundary, setBoundary] = useState<Tier>(() => readPrefs().boundary)
  const [showAllSuggestions, setShowAllSuggestions] = useState(false)
  // One game being tested in boundary duels: only its duels across that boundary
  const [testGame, setTestGame] = useState<{ key: string; from: Tier; kind: 'promote' | 'demote' } | null>(null)
  const groupMode = style === 'group'
  const [undoStack, setUndoStack] = useState<number[]>([]) // how many duels each answer recorded
  const [tierFilter, setTierFilter] = useState<Tier | 'all'>('all')
  // A nudged game the duels are being built around right now (see the banner below)
  const [recheckGame, setRecheckGame] = useState<string | null>(null)

  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ focus, style, boundary })) } catch { /* storage unavailable */ }
  }, [focus, style, boundary])

  const tiers = ranking.state?.tiers ?? {}
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ranking.rated.length }
    for (const r of ranking.rated) if (r.tier) c[r.tier] = (c[r.tier] ?? 0) + 1
    return c
  }, [ranking.rated])
  const untiered = games.filter(g => !tiers[playedKey(g)]).sort((a, b) => a.gameName.localeCompare(b.gameName))

  // Games nudged after a play that deliberate duels haven't re-placed yet, most pending first
  const pendingRecheck = useMemo(() => {
    const pending = recheckWeight(ranking.state?.duels ?? [], ranking.state?.tiers)
    return [...pending.entries()]
      .filter(([k]) => byKey.has(k) && ranking.state?.tiers[k])
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig, ranking.state?.duels, ranking.state?.tiers])
  // Settles by itself: once its duels are played the game drops out of the pending list
  const activeRecheck = recheckGame && pendingRecheck.includes(recheckGame) ? recheckGame : null

  // The games the duels work on: everything, or just one tier (the nudged
  // game's own tier while one is being re-placed, whatever "Work on" says)
  const focusKeys = useMemo(
    () => {
      const tier = activeRecheck ? ranking.state?.tiers[activeRecheck] : null
      return keys.filter(k => (tier ? ranking.state?.tiers[k] === tier : focus === 'all' || ranking.state?.tiers[k] === focus))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, focus, ranking.state?.tiers, activeRecheck],
  )

  // Duels start once every game has a tier. `pairSeed` re-picks after a skip
  // without touching the log; the pick is otherwise a function of the log.
  const ready = !!ranking.state && untiered.length === 0
  const pair = useMemo(
    () => (ready && !groupMode ? nextPair(focusKeys, ranking.state!.duels, ranking.state!.tiers, Math.random, activeRecheck ?? undefined) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusKeys, ranking.state?.duels, ready, groupMode, pairSeed, activeRecheck],
  )
  const group = useMemo(
    () => (ready && groupMode ? nextGroup(focusKeys, ranking.state!.duels, ranking.state!.tiers, GROUP_SIZE, Math.random, activeRecheck ?? undefined) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusKeys, ranking.state?.duels, ready, groupMode, pairSeed, activeRecheck],
  )
  const duelCount = ranking.state?.duels.length ?? 0

  // "Work on this" on a tier: duels from just that tier, shown right away. The
  // boundary style ignores the tier focus, so it switches to pairs.
  const workOn = (t: Tier) => {
    setFocus(t)
    if (style === 'boundary') setStyle('pairs')
    setPairSeed(s => s + 1)
    workRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }
  const toggleRecheck = (k: string) => {
    if (recheckGame === k) { setRecheckGame(null); return }
    setRecheckGame(k)
    if (style === 'boundary') setStyle('pairs') // boundary duels don't take a tier or a game
    setPairSeed(n => n + 1)
  }
  // Games nudged after a play that this duel is re-checking
  const rechecking = useMemo(() => {
    const pending = recheckWeight(ranking.state?.duels ?? [], ranking.state?.tiers)
    return (group ?? pair ?? []).filter(k => pending.has(k)).map(k => byKey.get(k)?.gameName).filter((n): n is string => !!n)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group, pair, ranking.state?.duels])

  // A boundary duel: the best of a tier against the weakest of the tier above it
  const boundaryOptions = TIERS.filter(t => {
    const up = tierAbove(t)
    return !!up && (counts[t] ?? 0) >= 1 && (counts[up] ?? 0) >= 1
  })
  const boundaryTier = boundaryOptions.includes(boundary) ? boundary : boundaryOptions[0]

  // How settled the order inside each tier is — two random halves of that tier's
  // own duels, ranked separately and compared. Deferred, so answering stays snappy.
  const deferredDuels = useDeferredValue(ranking.state?.duels)
  // What the latest answers did to the order: who moved, by how many places and how much score
  const moves = useMemo(
    () => (deferredDuels && (deferredDuels.length > 0 || (ranking.state?.tierLog.length ?? 0) > 0) ? recentMoves(keys, deferredDuels, tiers, 8, ranking.state?.tierLog) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, tiers, deferredDuels, ranking.state?.tierLog],
  )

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

  // Games that look strong or weak inside their tier but have no evidence across
  // a boundary yet: worth testing there
  const candidates = useMemo(
    () => (deferredDuels ? testCandidates(keys, deferredDuels, tiers, ranking.state?.dismissed) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, tiers, deferredDuels, ranking.state?.dismissed],
  )
  const candidateKeys = useMemo(() => new Set(candidates.map(c => c.key)), [candidates])
  // Read when a boundary pair is drawn, but deliberately not a reason to draw again:
  // candidates follow the duels one render later (deferred), and re-drawing then
  // changed the opponent a second time right after each answer
  const candidateKeysRef = useRef(candidateKeys)
  useEffect(() => { candidateKeysRef.current = candidateKeys }, [candidateKeys])
  const candidatePaging = usePagination(candidates, 5)
  // Where the game under test stands: still collecting, now suggested, or why not
  const testStatus = useMemo(
    () => (testGame && deferredDuels ? moveStatus(testGame.key, testGame.kind, keys, deferredDuels, tiers, ranking.state?.dismissed) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [testGame, keySig, tiers, deferredDuels, ranking.state?.dismissed],
  )

  const bPair = useMemo(() => {
    if (!ready || style !== 'boundary' || !boundaryTier) return null
    const above = tierAbove(boundaryTier)!
    const test = testGame && tiers[testGame.key] === testGame.from ? testGame : null
    if (test) {
      const lowerTier = test.kind === 'promote' ? test.from : tierBelow(test.from)!
      const upperTier = tierAbove(lowerTier)!
      const lower = test.kind === 'promote' ? [test.key] : keys.filter(k => tiers[k] === lowerTier)
      const upper = test.kind === 'promote' ? keys.filter(k => tiers[k] === upperTier) : [test.key]
      // a game under test meets a wide stretch of the other tier's edge, so the opponents don't repeat quickly
      const width = Math.max(8, Math.ceil(0.3 * Math.max(lower.length, upper.length)))
      // sides stay random, as in every duel: a fixed side would invite always clicking the same one
      // eslint-disable-next-line react-hooks/refs -- read on purpose, and not a reason to draw again (see candidateKeysRef)
      return boundaryPair(lower, upper, ranking.state!.duels, Math.random, candidateKeysRef.current, width)
    }
    // eslint-disable-next-line react-hooks/refs -- same as above
    return boundaryPair(keys.filter(k => tiers[k] === boundaryTier), keys.filter(k => tiers[k] === above), ranking.state!.duels, Math.random, candidateKeysRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keySig, ranking.state?.duels, ready, style, boundaryTier, pairSeed, testGame])

  const startTest = (c: { key: string; from: Tier; to: Tier; kind: 'promote' | 'demote' }) => {
    setTestGame({ key: c.key, from: c.from, kind: c.kind })
    setStyle('boundary')
    setBoundary(c.kind === 'promote' ? c.from : c.to)
    setPairSeed(n => n + 1)
    workRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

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

  const shown = useMemo(() => (tierFilter === 'all' ? ranking.rated : ranking.rated.filter(r => r.tier === tierFilter)), [ranking.rated, tierFilter])
  const paging = usePagination(shown, RANK_PAGE_SIZE, tierFilter)

  const name = (k: string) => byKey.get(k)?.gameName ?? k

  // Search in the ranking: jumps to the game (its page, scrolled into view,
  // highlighted) instead of filtering, so it is found in place among the others
  const [search, setSearch] = useState('')
  const [matchIdx, setMatchIdx] = useState(0)
  const [target, setTarget] = useState<{ key: string; n: number } | null>(null) // a game to bring into view (n: asked again for the same game)
  const scrolledRef = useRef(0) // the last n scrolled to
  const [highlight, setHighlight] = useState<string | null>(null)
  const rowRefs = useRef(new Map<string, HTMLLIElement>())
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []
    return ranking.rated.filter(r => name(r.key).toLowerCase().includes(q)).map(r => r.key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, ranking.rated, byKey])
  const goTo = (key: string | undefined) => {
    if (!key) { setHighlight(null); return }
    const g = ranking.rated.find(r => r.key === key)
    if (tierFilter !== 'all' && g?.tier !== tierFilter) setTierFilter('all') // the game is hidden by the tier filter
    setTarget(t => ({ key, n: (t?.n ?? 0) + 1 }))
    setHighlight(key)
  }
  // Runs after the render that has the right filter and page: first the page, then the scroll
  useEffect(() => {
    if (!target || scrolledRef.current === target.n) return
    const idx = shown.findIndex(r => r.key === target.key)
    if (idx < 0) return
    const wanted = Math.floor(idx / RANK_PAGE_SIZE)
    if (paging.page !== wanted) { paging.setPage(wanted); return }
    scrolledRef.current = target.n
    rowRefs.current.get(target.key)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, shown, paging.page])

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
            <p className="text-lg text-[var(--text-primary)] mb-3" data-testid="tier-game">{label(untiered[0])}</p>
            <div className="flex gap-2">
              {FIRST_TIERS.map(t => (
                <button key={t} className={btn} onClick={() => ranking.setTier(playedKey(untiered[0]), t)}>{TIER_LABELS[t]}</button>
              ))}
            </div>
          </section>
              ) : (
            <section>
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

                  {pendingRecheck.length > 0 && (
                    <div className="mb-3 rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text-secondary)]" data-testid="recheck-banner">
                      <p className="mb-1.5">↻ You nudged {pendingRecheck.length === 1 ? 'this game' : 'these games'} after a play. Duels with {pendingRecheck.length === 1 ? 'it' : 'them'} re-place {pendingRecheck.length === 1 ? 'it' : 'them'}:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {pendingRecheck.map(k => (
                          <button
                            key={k}
                            className={chip(activeRecheck === k)}
                            aria-pressed={activeRecheck === k}
                            onClick={() => toggleRecheck(k)}
                            title={activeRecheck === k ? 'Stop building duels around it' : 'Build the next duels around it'}
                          >
                            {name(k)} <span className="opacity-70">· {TIER_LABELS[tiers[k]]}</span>{activeRecheck === k ? ' ✓' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">{groupMode ? 'Which is your favourite?' : 'Which do you prefer?'}</h2>
                  {testGame && style === 'boundary' && (
                    <div className="mb-3 flex flex-col gap-1 rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text-secondary)]" data-testid="testing-game">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>Testing <b className="text-[var(--text-primary)]">{name(testGame.key)}</b> against {TIER_LABELS[testGame.kind === 'promote' ? tierAbove(testGame.from)! : tierBelow(testGame.from)!]}</span>
                        <button className="ml-auto underline" onClick={() => setTestGame(null)}>Stop</button>
                      </div>
                      {testStatus && (
                        <div className="flex flex-wrap items-center gap-2" data-testid="testing-status">
                          <span>{testStatus.evidence.surprising} for the move, {testStatus.evidence.expected} against</span>
                          {testStatus.state === 'collecting' && (
                            <span className="text-[var(--text-tertiary)]">needs {Math.round(testStatus.evidence.ratio * 100)}%{testStatus.evidence.surprising + testStatus.evidence.expected < testStatus.evidence.needed ? ` of at least ${testStatus.evidence.needed} results` : ''}: {testStatus.evidence.winsToGo} more {testStatus.evidence.winsToGo === 1 ? 'win' : 'wins'} in a row would do it</span>
                          )}
                          {testStatus.state === 'suggested' && (
                            <>
                              <span className="font-medium text-[var(--text-primary)]">enough results</span>
                              <button
                                className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)]"
                                aria-label={`Move ${name(testGame.key)} to ${TIER_LABELS[testStatus.suggestion.to]}`}
                                onClick={() => { ranking.setTier(testGame.key, testStatus.suggestion.to); setTestGame(null) }}
                              >
                                Move to {TIER_LABELS[testStatus.suggestion.to]}
                              </button>
                            </>
                          )}
                          {testStatus.state === 'conflict' && (
                            <span className="text-[var(--text-tertiary)]">it also loses clearly to the other tier, so no move is suggested</span>
                          )}
                          {testStatus.state === 'dismissed' && (
                            <span className="text-[var(--text-tertiary)]">you dismissed this suggestion earlier; it comes back after more results</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {style === 'boundary' ? (
                    !boundaryTier ? (
                      <p className="text-sm text-[var(--text-tertiary)]">Boundary duels need games in two neighbouring tiers.</p>
                    ) : bPair ? (
                      <div className="flex flex-col gap-2" data-testid="boundary-duel">
                        <div className="flex flex-col sm:flex-row gap-2">
                          {bPair.map(k => (
                            <button key={k} className={`${btn} flex-1 py-6 text-base`} onClick={() => answerPair(bPair[0], bPair[1], k)}>
                              <span className="block">{label(byKey.get(k)!)}</span>
                              <span className="mt-1 block text-[11px] text-[var(--text-tertiary)]">{TIER_LABELS[tiers[k]]}{testGame?.key === k ? ' · testing' : ''}</span>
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
                  {moves.length > 0 && (
                    <details open className="mt-5" data-testid="recent-moves">
                      <summary className="cursor-pointer text-sm font-medium text-[var(--text-primary)]">Recent moves</summary>
                      <ul className="mt-2 flex flex-col gap-2">
                        {moves.map((m, i) => (
                          <li key={i} className="rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                            <p className="mb-1">{moveTitle(m, name)}</p>
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                              {m.games.map(g => <MovedGameLine key={g.key} g={g} name={name(g.key)} tier={g.tier} />)}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
              </>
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
                  <li key={t} className={`flex flex-wrap items-center gap-2 rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs ${focus === t && style !== 'boundary' ? 'ring-2 ring-[var(--accent)]' : ''}`}>
                    <TierBadge tier={t} />
                    <span className="min-w-0 flex-1 text-[var(--text-secondary)]" data-testid={`status-${t}`}>{statusText(t)}</span>
                    {(counts[t] ?? 0) >= 3 && (
                      <button
                        className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)]"
                        onClick={() => workOn(t)}
                        aria-label={`Work on ${TIER_LABELS[t]}`}
                        aria-pressed={focus === t && style !== 'boundary'}
                      >
                        {focus === t && style !== 'boundary' ? 'Working on this ✓' : 'Work on this'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            {candidates.length > 0 && (
              <section data-testid="worth-testing" aria-label="Worth testing">
                <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">Worth testing · {candidates.length}</h2>
                <ul className="flex flex-col gap-1.5">
                  {candidatePaging.pageItems.map(c => (
                    <li key={c.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text-primary)]">{name(c.key)}</span>
                      <TierBadge tier={c.from} />
                      <span aria-hidden="true">{c.kind === 'promote' ? '↑' : '↓'}</span>
                      <TierBadge tier={c.to} />
                      <span className="basis-full text-[11px] text-[var(--text-tertiary)]" data-testid={`evidence-${c.key}`}>
                        {c.evidence.surprising + c.evidence.expected === 0
                          ? `no duels against ${TIER_LABELS[c.to]} yet`
                          : c.evidence.surprising + c.evidence.expected < c.evidence.needed
                            ? `${c.evidence.surprising + c.evidence.expected} of ${c.evidence.needed} results so far: ${c.evidence.surprising} for the move, ${c.evidence.expected} against`
                            : `${c.evidence.surprising + c.evidence.expected} results: ${c.evidence.surprising} for the move, ${c.evidence.expected} against · needs ${Math.round(c.evidence.ratio * 100)}% for the move, ${c.evidence.winsToGo} more ${c.evidence.winsToGo === 1 ? 'win' : 'wins'} in a row would do it`}
                      </span>
                      <button
                        className="shrink-0 px-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        aria-label={`Not now for ${name(c.key)}`}
                        title="Take it off this list until there is more to go on"
                        onClick={() => ranking.dismissSuggestion(c.key, c.from, c.duels)}
                      >
                        Not now
                      </button>
                      <button
                        className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)]"
                        aria-label={`Test ${name(c.key)} in boundary duels`}
                        title={`Duels of just this game against ${TIER_LABELS[c.to]} games`}
                        onClick={() => startTest(c)}
                      >
                        Test
                      </button>
                      <button
                        className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-muted)] px-2 py-0.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)]"
                        aria-label={`Move ${name(c.key)} to ${TIER_LABELS[c.to]} anyway`}
                        title="Your call: move it now, without waiting for more results"
                        onClick={() => ranking.setTier(c.key, c.to)}
                      >
                        Move to {TIER_LABELS[c.to]}
                      </button>
                    </li>
                  ))}
                </ul>
                <Pagination pagination={candidatePaging} label="Worth testing" className="mt-2" />
              </section>
            )}

            {suggestions.length > 0 && (
              <section data-testid="suggestions" aria-label="Suggested moves">
                <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">Suggested moves · {suggestions.length}</h2>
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
            <div className="mb-2 flex items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={e => { setSearch(e.target.value); setMatchIdx(0); const q = e.target.value.trim().toLowerCase(); goTo(q ? ranking.rated.find(r => name(r.key).toLowerCase().includes(q))?.key : undefined) }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && matches.length > 0) {
                    e.preventDefault()
                    const next = (matchIdx + (e.shiftKey ? matches.length - 1 : 1)) % matches.length
                    setMatchIdx(next)
                    goTo(matches[next])
                  }
                }}
                placeholder="Find a game…"
                aria-label="Find a game in the ranking"
                className="min-w-0 flex-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
              />
              {search.trim() && (
                <span className="shrink-0 text-xs text-[var(--text-tertiary)]" data-testid="search-count">
                  {matches.length === 0 ? 'no match' : `${matchIdx + 1} of ${matches.length} · Enter for next`}
                </span>
              )}
            </div>
            <ol className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {groupRated(paging.pageItems, name).map(grp => (
                <Fragment key={grp.id}>
                  <li role="presentation" className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-3 pb-1 text-xs text-[var(--text-secondary)]" data-testid="rank-band">
                    {grp.tier && <TierBadge tier={grp.tier} />}
                    {grp.band ? (
                      <>
                        <b className="text-[var(--text-primary)]">Place {grp.band.index} of {grp.band.count}</b>
                        <span>{grp.band.size === 1 ? `rank #${grp.band.first}` : `${grp.band.size} games, ranks ≈ #${grp.band.first}–#${grp.band.last}`}</span>
                        <span className="tabular-nums">★ {grp.games[0].score.toFixed(1)}</span>
                        {grp.band.size > 1 && <span className="text-[var(--text-tertiary)]" title="The duels can't tell these games apart yet, so they are listed alphabetically and share a score">· can&apos;t be told apart yet</span>}
                      </>
                    ) : (
                      <span className="text-[var(--text-tertiary)]" title="Placed at the bottom of its tier until it has a duel">no duels yet</span>
                    )}
                  </li>
                  {grp.games.map(r => (
                  <li
                    key={r.key}
                    ref={el => { if (el) rowRefs.current.set(r.key, el); else rowRefs.current.delete(r.key) }}
                    data-highlighted={highlight === r.key || undefined}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pl-3 text-sm ${highlight === r.key ? 'rounded-md bg-[var(--accent-tint)] ring-2 ring-[var(--accent)]' : ''}`}
                  >
                    {/* On a phone the name gets a line of its own (and may wrap), the tier, score and Re-rank under it; from sm up it is one line */}
                    <span className="min-w-0 basis-full break-words text-[var(--text-primary)] sm:flex-1 sm:basis-0 sm:truncate">{name(r.key)}</span>
                    {r.tier && <TierBadge tier={r.tier} gameName={name(r.key)} onChange={t => ranking.setTier(r.key, t)} />}
                    {r.duels === 0 && <span className="text-[11px] text-[var(--text-tertiary)]" title="Placed at the bottom of its tier until it has a duel">no duels yet</span>}
                    <span className="text-xs text-[var(--text-tertiary)]" title={`${r.duels} duels`}>{CONFIDENCE_DOTS[r.confidence]}</span>
                    <span className="w-10 text-right font-medium text-[var(--text-primary)]" title="Games whose order the duels can't separate share a score; it differs only where the order is backed by results">{r.score.toFixed(1)}</span>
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
                </Fragment>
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
