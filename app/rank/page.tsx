'use client'
import { useMemo, useState } from 'react'
import { PLATFORM_SHORT_LABELS } from '@/lib/types'
import { playedKey, PlayedGame } from '@/lib/backlog/played'
import { Tier, TIERS, nextPair } from '@/lib/ranking/rating'
import { usePlayedGames } from '@/hooks/usePlayedGames'
import { useRanking } from '@/hooks/useRanking'
import { splitHalfReliability, reliabilityLabel, RELIABLE, MIN_DUELS_PER_GAME, TARGET_DUELS_PER_GAME } from '@/lib/ranking/reliability'
import TopNav from '@/components/TopNav'

const TIER_LABELS: Record<Tier, string> = { great: 'Great', good: 'Good', okay: 'Okay' }
const CONFIDENCE_DOTS = { low: '●○○', medium: '●●○', high: '●●●' } as const

const btn = 'text-sm px-4 py-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-muted-hover)] transition-colors disabled:opacity-40'

export default function RankPage() {
  const { games, loading } = usePlayedGames()
  const byKey = useMemo(() => new Map(games.map(g => [playedKey(g), g])), [games])
  const keys = useMemo(() => games.map(playedKey), [games])
  const keySig = keys.join('|')
  const ranking = useRanking(keys)
  const [pairSeed, setPairSeed] = useState(0)
  const [confirmReset, setConfirmReset] = useState<string | null>(null)

  const tiers = ranking.state?.tiers ?? {}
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
              ? `${duelCount} duels so far (${(duelCount / Math.max(1, keys.length)).toFixed(1)} per game). A reliability reading appears at about ${MIN_DUELS_PER_GAME * keys.length}; aim for roughly ${TARGET_DUELS_PER_GAME * keys.length} for a usable ranking.`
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
              {TIERS.map(t => (
                <button key={t} className={btn} onClick={() => ranking.setTier(playedKey(untiered[0]), t)}>{TIER_LABELS[t]}</button>
              ))}
            </div>
          </section>
        ) : (
          <section className="mb-8">
            <h2 className="text-sm font-medium text-[var(--text-primary)] mb-3">Which do you prefer?</h2>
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
          </section>
        )}

        {ranking.rated.length > 0 && (
          <section>
            <h2 className="text-sm font-medium text-[var(--text-primary)] mb-2">Ranking</h2>
            <ol className="flex flex-col divide-y divide-[var(--border-subtle)]">
              {ranking.rated.map(r => (
                <li key={r.key} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-7 text-right text-[var(--text-tertiary)]">{r.rank}</span>
                  <span className="flex-1 truncate text-[var(--text-primary)]">{name(r.key)}</span>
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
          </section>
        )}
      </div>
    </div>
  )
}
