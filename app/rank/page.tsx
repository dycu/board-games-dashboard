'use client'
import { useEffect, useMemo, useState } from 'react'
import { PLATFORM_SHORT_LABELS } from '@/lib/types'
import { playedKey, PlayedGame } from '@/lib/backlog/played'
import { Tier, TIERS, TIER_LABELS, tierAbove, nextPair } from '@/lib/ranking/rating'
import { splitQueue } from '@/lib/ranking/split'
import { usePlayedGames } from '@/hooks/usePlayedGames'
import { useRanking } from '@/hooks/useRanking'
import { splitHalfReliability, reliabilityLabel, RELIABLE, MIN_DUELS_PER_GAME } from '@/lib/ranking/reliability'
import TopNav from '@/components/TopNav'
import TierBadge from '@/components/TierBadge'
import Pagination, { usePagination } from '@/components/Pagination'

// New games are first placed in one of these; Top picks is reached later, by
// splitting a tier (see "Pick your top picks" below)
const FIRST_TIERS: Tier[] = ['great', 'good', 'okay']
const CONFIDENCE_DOTS = { low: '●○○', medium: '●●○', high: '●●●' } as const

const btn = 'text-sm px-4 py-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)] transition-colors disabled:opacity-40'
const chip = (active: boolean) => `text-xs px-2.5 py-0.5 rounded-full font-medium transition-colors
  ${active ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`

export default function RankPage() {
  const { games, loading } = usePlayedGames()
  const byKey = useMemo(() => new Map(games.map(g => [playedKey(g), g])), [games])
  const keys = useMemo(() => games.map(playedKey), [games])
  const keySig = keys.join('|')
  const ranking = useRanking(keys)
  const [pairSeed, setPairSeed] = useState(0)
  const [confirmReset, setConfirmReset] = useState<string | null>(null)
  const [mode, setMode] = useState<'duels' | 'split'>('duels')
  const [splitTier, setSplitTier] = useState<Tier>('great')
  const [lastSplit, setLastSplit] = useState<{ key: string; promotedFrom?: Tier } | null>(null)
  const [pinned, setPinned] = useState<string | null>(null) // a game brought back by Undo, shown first again
  const [tierFilter, setTierFilter] = useState<Tier | 'all'>('all')

  const tiers = ranking.state?.tiers ?? {}
  const reviewed = ranking.state?.reviewed ?? {}
  const untiered = games.filter(g => !tiers[playedKey(g)]).sort((a, b) => a.gameName.localeCompare(b.gameName))

  // Duels start once every game has a tier. `pairSeed` re-picks after a skip
  // without touching the log; the pair is otherwise a function of the log.
  const pair = useMemo(
    () => (ranking.state && untiered.length === 0 ? nextPair(keys, ranking.state.duels, ranking.state.tiers) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, ranking.state, untiered.length, pairSeed],
  )
  const duelCount = ranking.state?.duels.length ?? 0

  // How settled the order is: do two random halves of my own duels agree?
  const reliability = useMemo(
    () => (ranking.state ? splitHalfReliability(keys, ranking.state.duels) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [keySig, ranking.state?.duels],
  )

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

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ranking.rated.length }
    for (const r of ranking.rated) if (r.tier) c[r.tier] = (c[r.tier] ?? 0) + 1
    return c
  }, [ranking.rated])
  const shown = useMemo(() => (tierFilter === 'all' ? ranking.rated : ranking.rated.filter(r => r.tier === tierFilter)), [ranking.rated, tierFilter])
  const paging = usePagination(shown, 50, tierFilter)

  const name = (k: string) => byKey.get(k)?.gameName ?? k
  const label = (g: PlayedGame) => `${g.gameName} · ${PLATFORM_SHORT_LABELS[g.platform]}`

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={<span className="hidden sm:inline">{games.length} played · {duelCount} duels</span>} />
      <div className="flex-1 overflow-y-auto p-5 max-w-3xl mx-auto w-full">
        {ranking.error && <p className="mb-3 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">⚠ {ranking.error}</p>}
        {ranking.state && (
          <p
            className="mb-4 text-xs text-[var(--text-secondary)]"
            title="Two random halves of your duels are ranked separately and compared; the closer they agree, the less more duels will change"
            data-testid="reliability"
          >
            {reliability === null
              ? `${duelCount} duels so far (${(duelCount / Math.max(1, keys.length)).toFixed(1)} per game). A reliability reading appears at about ${MIN_DUELS_PER_GAME * keys.length}.`
              : reliability.value >= RELIABLE
                ? `Reliability ${reliability.value.toFixed(2)} — ${reliabilityLabel(reliability.value)}. More duels won't change the order much.`
                : `Reliability ${reliability.value.toFixed(2)} (${reliabilityLabel(reliability.value)}) · ${reliability.duelsNeeded > 8 * keys.length ? 'many more duels' : `about ${reliability.duelsNeeded} more duels`} to settle.`}
          </p>
        )}
        {(loading || !ranking.state) ? (
          <p className="text-sm text-[var(--text-tertiary)] text-center py-8">Loading…</p>
        ) : untiered.length > 0 ? (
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
          <section className="mb-8">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <button className={chip(mode === 'duels')} onClick={() => setMode('duels')} aria-pressed={mode === 'duels'}>Duels</button>
              <button className={chip(mode === 'split')} onClick={() => setMode('split')} aria-pressed={mode === 'split'}>Pick your top picks</button>
            </div>

            {mode === 'duels' ? (
              <>
                <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">Which do you prefer?</h2>
                <p className="text-xs text-[var(--text-tertiary)] mb-3">Duels compare games within the same tier; a higher tier always ranks above a lower one.</p>
                {pair ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col sm:flex-row gap-2">
                      {pair.map(k => (
                        <button key={k} className={`${btn} flex-1 py-6 text-base`} onClick={() => ranking.duel(pair[0], pair[1], k)}>
                          {label(byKey.get(k)!)}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2 text-xs">
                      <button className={btn} onClick={() => ranking.duel(pair[0], pair[1], null)}>Can&apos;t choose (tie)</button>
                      <button className={btn} onClick={() => setPairSeed(s => s + 1)}>Skip</button>
                      <button className={`${btn} ml-auto`} disabled={duelCount === 0} onClick={() => ranking.undo()}>Undo last</button>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-[var(--text-tertiary)]">Nothing left to compare yet.</p>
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
  )
}
