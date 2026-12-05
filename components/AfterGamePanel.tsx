'use client'
import { useEffect, useMemo, useState } from 'react'
import { PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { ReviewGame, reviewKey } from '@/lib/afterGame'
import { Reaction, REACTIONS, TIER_LABELS, Tier, Duel, bandLabel, RatedGame, nextPair, quickDuelsNeeded } from '@/lib/ranking/rating'
import { Ladder, PlaceSample, standingLadder } from '@/lib/ranking/ladder'
import PlaceGamesPopup from '@/components/PlaceGamesPopup'
import { playedKey } from '@/lib/backlog/played'
import { useActiveSnapshot } from '@/hooks/useActiveSnapshot'
import TierBadge from '@/components/TierBadge'
import { useBacklog } from '@/hooks/useBacklog'
import { useRankingAttention } from '@/components/RankingAttentionProvider'
import { useOpponentsContext } from '@/components/OpponentsProvider'
import BacklogListChips from '@/components/BacklogListChips'
import TagEditor from '@/components/TagEditor'
import { TableMovesView, useTableMoves, summarizeMoves } from '@/components/TableMovesPopup'
import { useFinishedSnapshot } from '@/hooks/useFinishedSnapshot'
import { globalOpponents, medianResponseSeconds, playerHref } from '@/lib/opponents/stats'
import { formatDuration } from '@/lib/connectors/utils'
import { niceTimeMax, formatDurationShort } from '@/lib/waitScale'
import Link from 'next/link'

const REACTION_LABEL: Record<Reaction, string> = { '=': 'as expected', '-': 'lower', '+': 'higher', '++': 'much higher' }
const REACTION_SIGN: Record<Reaction, string> = { '=': '=', '-': '−', '+': '+', '++': '++' }

interface Standing { rank: number; score: number; tier?: Tier; band?: { index: number; count: number; size: number } }
interface ReactionResult { tier?: Tier; before?: Standing; after?: Standing; total: number }

const fmt = (n: number) => n.toFixed(1)

// "place 3 → 2", or just where it is now when it was in no place before or changed tier
function bandMove(before: Standing, after: Standing): string {
  if (!after.band) return 'no duels yet'
  if (before.band && before.tier === after.tier && before.band.index !== after.band.index) return `place ${before.band.index} → ${after.band.index} of ${after.band.count}`
  return `place ${after.band.index} of ${after.band.count}${before.band && before.tier === after.tier ? ', same place' : ''}`
}

// How long one opponent took to answer my moves, oldest on the left, with the
// axis in time and the typical wait as a dashed line — the samples are the
// platform-tracked waits after each of my moves (the last 30 at most)
function WaitChart({ samples }: { samples: number[] }) {
  const median = medianResponseSeconds(samples)
  if (median === null || samples.length < 2) return null
  const W = 280, H = 84, LEFT = 30, RIGHT = 4, TOP = 6, BOTTOM = 18
  const plotW = W - LEFT - RIGHT, plotH = H - TOP - BOTTOM
  const top = niceTimeMax(Math.max(...samples, median))
  const y = (v: number) => TOP + plotH - (v / top) * plotH
  const bw = plotW / samples.length
  const ticks = [0, top / 2, top]
  const medianNearTop = y(median) - TOP < 9 // keep its label clear of the top gridline's
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[280px] h-auto" role="img" aria-label={`Waits after your last ${samples.length} moves, typically ${formatDuration(median)}, longest ${formatDuration(Math.max(...samples))}`}>
      {ticks.map(t => (
        <g key={t}>
          <line x1={LEFT} x2={W - RIGHT} y1={y(t)} y2={y(t)} style={{ stroke: 'var(--border-default)', strokeWidth: 0.75 }} />
          <text x={LEFT - 4} y={y(t) + 3} textAnchor="end" style={{ fill: 'var(--text-tertiary)', fontSize: 9 }}>{formatDurationShort(t)}</text>
        </g>
      ))}
      {samples.map((v, i) => (
        <rect key={i} x={LEFT + i * bw + 0.5} y={y(v)} width={Math.max(1, bw - 1.5)} height={TOP + plotH - y(v)} rx="1" style={{ fill: 'var(--border-dashed)' }} />
      ))}
      <line x1={LEFT} x2={W - RIGHT} y1={y(median)} y2={y(median)} style={{ stroke: 'var(--accent)', strokeWidth: 1.5, strokeDasharray: '3 2' }} />
      <text x={W - RIGHT} y={medianNearTop ? y(median) + 10 : y(median) - 3} textAnchor="end" style={{ fill: 'var(--accent)', fontSize: 9, fontWeight: 600 }}>typical {formatDurationShort(median)}</text>
      <text x={LEFT} y={H - 4} style={{ fill: 'var(--text-tertiary)', fontSize: 9 }}>older moves</text>
      <text x={W - RIGHT} y={H - 4} textAnchor="end" style={{ fill: 'var(--text-tertiary)', fontSize: 9 }}>latest</text>
    </svg>
  )
}

// Display names for ranking keys ("bga:the oracle of delphi"), from the finished
// games on the server; anything unknown falls back to the key's own text
function useNameOf(): (key: string) => string {
  const finished = useFinishedSnapshot()
  const active = useActiveSnapshot()
  return useMemo(() => {
    const names = new Map<string, string>()
    const add = (g: { platform: ReviewGame['platform']; gameName: string; gameType?: string }) => names.set(playedKey(g), g.gameType || g.gameName)
    finished?.forEach(add)
    active?.forEach(add)
    return (key: string) => {
      const [platform, ...rest] = key.split(':')
      const name = names.get(key) ?? rest.join(':').replace(/\b\w/g, ch => ch.toUpperCase())
      const short = PLATFORM_SHORT_LABELS[platform as keyof typeof PLATFORM_SHORT_LABELS]
      return short ? `${name} · ${short}` : name
    }
  }, [finished, active])
}

// Where the game stands right now: its tier, score and place, and the places just
// above and below it. Games in one place can't be told apart, so a place is shown
// by a few of its games and a popup with all of them, not as a ladder of single games.
function StandingLadder({ ladder, nameOf, thisGame }: { ladder: Ladder | null; nameOf: (key: string) => string; thisGame: string }) {
  const [open, setOpen] = useState<{ title: string; tier?: Tier; games: RatedGame[] } | null>(null)
  if (!ladder) {
    return <p className="text-xs text-[var(--text-secondary)]">Not ranked yet. Your answer below sets its first tier.</p>
  }
  const tier = ladder.self.tier
  const placeRow = (kind: 'above' | 'same' | 'below', p: PlaceSample) => {
    const more = p.all.length - p.examples.length
    const label = kind === 'same' ? 'Shares its place with' : kind === 'above' ? 'Place above' : 'Place below'
    return (
      <li key={kind} data-testid={`place-${kind}`} className="flex items-start gap-2 px-2 py-1 rounded-md text-xs text-[var(--text-secondary)]">
        <span aria-hidden="true" className="w-3 shrink-0 text-center text-[var(--text-tertiary)]">{kind === 'above' ? '↑' : kind === 'below' ? '↓' : ''}</span>
        <span className="flex-1 min-w-0">
          <span className="text-[var(--text-tertiary)]">{label}{kind !== 'same' && ` (place ${p.index})`}: </span>
          {p.examples.map(g => nameOf(g.key)).join(', ')}
          {more > 0 && <span className="text-[var(--text-tertiary)]"> · +{more} more</span>}
        </span>
        {more > 0 && (
          <button
            onClick={() => setOpen({ title: kind === 'same' ? `Your place ${p.index} of ${p.count}` : `Place ${p.index} of ${p.count}`, tier, games: p.all })}
            aria-label={`Show all ${p.all.length} games in ${kind === 'same' ? 'your place' : `place ${p.index}`}`}
            className="shrink-0 underline text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            all {p.all.length}
          </button>
        )}
        {kind !== 'same' && <span className="tabular-nums shrink-0 text-[var(--text-tertiary)]">{p.score.toFixed(1)}</span>}
      </li>
    )
  }
  return (
    <div className="flex flex-col gap-1.5" data-testid="standing">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-secondary)]">
        {tier && <TierBadge tier={tier} />}
        <span>
          score <b className="text-[var(--text-primary)] tabular-nums">{ladder.self.score.toFixed(1)}</b>
          <span className="text-[var(--text-tertiary)]"> · {ladder.self.band ? `place ${ladder.self.band.index} of ${ladder.self.band.count} in its tier` : 'no duels yet'}</span>
        </span>
      </div>
      <ul className="flex flex-col gap-0.5" aria-label="Places around it">
        {ladder.self.band?.index === 1 && <li className="px-2 py-0.5 text-[11px] text-[var(--text-tertiary)]">best place of its tier</li>}
        {ladder.placeAbove && placeRow('above', ladder.placeAbove)}
        <li className="flex items-center gap-2 px-2 py-1 rounded-md text-xs bg-[var(--accent-tint)] font-semibold text-[var(--text-primary)]" aria-current="true">
          <span aria-hidden="true" className="w-3 shrink-0 text-center text-[var(--text-tertiary)]">▸</span>
          <span className="flex-1 min-w-0 truncate">{thisGame}</span>
          <span className="tabular-nums shrink-0 text-[var(--text-tertiary)]">{ladder.self.score.toFixed(1)}</span>
        </li>
        {ladder.placeSame && placeRow('same', ladder.placeSame)}
        {ladder.placeBelow && placeRow('below', ladder.placeBelow)}
        {ladder.self.band && ladder.self.band.index === ladder.self.band.count && <li className="px-2 py-0.5 text-[11px] text-[var(--text-tertiary)]">last place of its tier</li>}
      </ul>
      {open && <PlaceGamesPopup title={open.title} tier={open.tier} games={open.games} nameOf={nameOf} onClose={() => setOpen(null)} />}
    </div>
  )
}

// A nudge only says "higher" or "lower", which puts the game near the top or bottom
// of its tier; a few quick duels with games of that tier put it where it belongs
// (about 3 to 5, see quickDuelsNeeded). Each answer is an ordinary duel, the same as
// on the Rank tab, so stopping early loses nothing: the Rank tab keeps asking for
// the rest.
function QuickPlace({ gameKey, title, strong, tiers, duels, nameOf, onAnswered }: {
  gameKey: string
  title: string
  strong: boolean
  tiers: Record<string, Tier>
  duels: Duel[]
  nameOf: (key: string) => string
  onAnswered: () => Promise<void> // re-reads the ranking, so the next pair comes from what was just said
}) {
  const [asked, setAsked] = useState(0)
  const [stopped, setStopped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const tier = tiers[gameKey]
  const tierKeys = useMemo(() => Object.keys(tiers).filter(k => tiers[k] === tier), [tiers, tier])
  const needed = quickDuelsNeeded(tierKeys.length, strong)
  const done = stopped || asked >= needed
  const pair = useMemo(
    () => (done ? null : nextPair(tierKeys, duels, tiers, Math.random, gameKey)),
    [done, tierKeys, duels, tiers, gameKey],
  )
  const opponent = pair ? (pair[0] === gameKey ? pair[1] : pair[0]) : null
  if (!tier || tierKeys.length < 2) return null

  const answer = async (winner: string | null) => {
    if (!opponent || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/ranking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'duel', a: gameKey, b: opponent, winner }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Server error ${res.status}`)
      await onAnswered()
      setAsked(n => n + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const choice = 'rounded-lg border px-2 py-2 text-sm font-medium bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-default)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60 break-words'
  return (
    <div data-testid="quick-place" className="rounded-md border border-dashed border-[var(--accent-border-hover)] bg-[var(--accent-tint)] px-3 py-2.5 flex flex-col gap-2">
      <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
        {done ? 'Placed' : `Place it · duel ${asked + 1} of ${needed}`}
      </p>
      {!done && opponent && (
        <>
          <p className="text-xs text-[var(--text-secondary)]">Which do you like more?</p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => answer(gameKey)} disabled={busy} className={choice}>{title}</button>
            <button onClick={() => answer(opponent)} disabled={busy} className={choice}>{nameOf(opponent)}</button>
          </div>
          <div className="flex items-center justify-between text-xs">
            <button onClick={() => answer(null)} disabled={busy} className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline">About equal</button>
            <button onClick={() => setStopped(true)} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">Stop here</button>
          </div>
        </>
      )}
      {done && (
        <p className="text-xs text-[var(--text-secondary)]">
          {asked > 0 ? `${asked} ${asked === 1 ? 'duel' : 'duels'} played — ` : ''}where it stands is shown above.
          {stopped && asked < needed && ' The Rank tab will ask for the rest.'}
        </p>
      )}
      {error && <p className="text-xs text-red-600">⚠ {error}</p>}
    </div>
  )
}

function PlayerRow({ platform, name, stat, samples, tags, allTags, onSaveTags }: {
  platform: ReviewGame['platform']
  name: string
  stat?: { games: number; iWon: number; theyWon: number; lastPlayedAt: Date | null }
  samples: number[]
  tags: string[]
  allTags: string[]
  onSaveTags: (tags: string[]) => void
}) {
  const median = medianResponseSeconds(samples)
  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0 border-t first:border-t-0 border-dashed border-[var(--border-default)]">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Link href={playerHref(platform, name)} className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline">{name}</Link>
        <span className="text-xs text-[var(--text-secondary)]">
          {stat
            ? `${stat.games} ${stat.games === 1 ? 'game' : 'games'} together · you won ${stat.iWon}, they won ${stat.theyWon}`
            : 'no finished games together in the loaded history'}
        </span>
      </div>
      {median !== null ? (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-[var(--text-secondary)]">
            You usually wait <b className="text-[var(--text-primary)]">{formatDuration(median)}</b> for their move
            <span className="text-[var(--text-tertiary)]"> · last {samples.length} moves</span>
          </span>
          <WaitChart samples={samples} />
        </div>
      ) : (
        <span className="text-xs text-[var(--text-tertiary)]">No waiting times recorded for them yet.</span>
      )}
      <TagEditor tags={tags} suggestions={allTags} onSave={onSaveTags} />
    </div>
  )
}

// Moves per day at this table, who made them
function TurnsSection({ gameId }: { gameId: string }) {
  const moves = useTableMoves(gameId)
  const summary = useMemo(() => summarizeMoves(moves.days), [moves.days])
  if (moves.days !== null && !summary && !moves.error) return null // nothing was tracked for this table
  return (
    <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">Turns at this table</p>
        {summary && <span className="text-xs text-[var(--text-secondary)]">{summary.total} moves · you {summary.mine}, others {summary.others}</span>}
      </div>
      {/* the chart draws in fixed light colours, so it keeps a light ground in both themes */}
      <div className="rounded-md bg-white p-2 text-[#1a1a1a]"><TableMovesView {...moves} /></div>
    </div>
  )
}

// One panel for everything worth saying about a play that just ended: how it
// felt (nudges the game's position inside its tier), which backlog lists the
// game belongs in, and tags for the people at the table. (No note here: notes
// are for judging the next move of a running game, not for the game itself.)
// Lists and tags save as they are clicked; the rating saves with the button.
export default function AfterGamePanel({ game, onClose, onDone }: {
  game: ReviewGame
  onClose: () => void // closed without saving (Skip, Escape, backdrop)
  onDone: () => void // saved
}) {
  const title = game.gameType || game.gameName
  const key = reviewKey(game)
  const backlog = useBacklog()
  const opponents = useOpponentsContext()
  const rankingAttention = useRankingAttention()
  const [reaction, setReaction] = useState<Reaction | null>(null)
  const [ranking, setRanking] = useState<{ tiers: Record<string, Tier>; duels: Duel[] }>({ tiers: {}, duels: [] })
  const nameOf = useNameOf()
  const finishedGames = useFinishedSnapshot()
  const [saved, setSaved] = useState<Reaction | null>(null)
  const [saving, setSaving] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0) // re-reads the ranking after a save, so the neighbours show where the game moved to
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ReactionResult | null>(null)

  // A nudge is about the game, but each play can give its own: they add up over
  // time. What was already said after THIS play shows here, and saving replaces it.
  useEffect(() => {
    let cancelled = false
    fetch('/api/ranking').then(r => r.json()).then(j => {
      if (cancelled) return
      setRanking({ tiers: j?.tiers ?? {}, duels: j?.duels ?? [] })
      const prior = j?.reactions?.[game.id] as Reaction | undefined
      if (prior && REACTIONS.includes(prior)) { setReaction(prior); setSaved(prior) }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [game.id, refreshTick])

  // Re-reads the ranking (the tiers and the duels) without touching what was said about this play
  const reloadRanking = async () => {
    const j = await fetch('/api/ranking').then(r => r.json()).catch(() => null)
    if (j) setRanking({ tiers: j.tiers ?? {}, duels: j.duels ?? [] })
    rankingAttention.reload() // each duel counts toward the re-check this nudge asked for
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const ladder = useMemo(() => standingLadder(key, ranking.tiers, ranking.duels), [key, ranking])

  // every tag already used on any platform, so the ones made for people elsewhere can be picked here too
  const allTags = [...new Set(Object.values(opponents.byPlatform ?? {}).flatMap(entries => Object.values(entries ?? {}).flatMap(e => e.tags)))].sort()
  // Records against each person, from the finished games already loaded on this device
  const records = useMemo(
    () => globalOpponents(finishedGames ?? [], opponents.byPlatform ?? {}).filter(o => o.platform === game.platform),
    [finishedGames, opponents.byPlatform, game.platform],
  )
  const statOf = (name: string) => records.find(o => o.name.toLowerCase() === name.toLowerCase())
  const tagsOf = (name: string) => opponents.byPlatform?.[game.platform]?.[name]?.tags ?? []

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      if (reaction !== saved) {
        const res = await fetch('/api/ranking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reaction', ref: game.id, key, reaction }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error ?? `Server error ${res.status}`)
        setResult(json.result as ReactionResult)
        rankingAttention.reload() // the Rank tab picks up the re-check this nudge asks for
        setRefreshTick(n => n + 1)
        setSaved(reaction)
        // As expected moves nothing, so there is no result worth stopping for
        if (reaction === '=') { onDone(); return }
      }
      if (reaction === saved) { onDone(); return }
      if (!reaction) { onDone(); return }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const badgeClass = BADGE_COLORS[game.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`After the game: ${title}`}
        onClick={e => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl"
      >
        <div className="px-4 pt-4 pb-3 border-b border-[var(--border-default)]">
          <div className="flex items-center gap-2">
            <span title={PLATFORM_LABELS[game.platform]} className={`text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${badgeClass}`}>
              {PLATFORM_SHORT_LABELS[game.platform]}
            </span>
            <span className="text-xs text-[var(--text-tertiary)]">Game finished</span>
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-1">{title}</h2>
          {game.gameType && game.gameName !== game.gameType && (
            <p className="text-xs text-[var(--text-tertiary)]">{game.gameName}</p>
          )}
          {game.players.length > 0 && <p className="text-xs text-[var(--text-secondary)]">with {game.players.join(', ')}</p>}
        </div>

        <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-col gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">Where it stands now</p>
          <StandingLadder ladder={ladder} nameOf={nameOf} thisGame={title} />
          <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mt-1">Is it better than you thought?</p>
          <div className="grid grid-cols-4 gap-2" role="group" aria-label="Rating">
            {REACTIONS.map(r => (
              <button
                key={r}
                onClick={() => setReaction(prev => prev === r ? null : r)}
                aria-pressed={reaction === r}
                className={`rounded-lg border py-2.5 flex flex-col items-center gap-0.5 transition-colors
                  ${reaction === r ? 'bg-[var(--accent)] text-white border-[var(--accent)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`}
              >
                <span className="text-xl font-bold leading-none">{REACTION_SIGN[r]}</span>
                <span className="text-[11px] opacity-90">{REACTION_LABEL[r]}</span>
              </button>
            ))}
          </div>
          {result && (
            <div className="text-xs rounded-md bg-[var(--bg-muted)] px-3 py-2 text-[var(--text-secondary)]" aria-live="polite">
              {result.tier && <>Placed in <b>{TIER_LABELS[result.tier]}</b>. </>}
              {result.before && result.after && (result.before.rank !== result.after.rank || result.before.score !== result.after.score) ? (
                <>Score {fmt(result.before.score)} → <b>{fmt(result.after.score)}</b> · {bandMove(result.before, result.after)}</>
              ) : result.after ? (
                <>Score <b>{fmt(result.after.score)}</b> · {result.after.band ? bandLabel(result.after as Parameters<typeof bandLabel>[0] & Standing) : 'no duels yet'}{result.before ? ', unchanged' : ''}</>
              ) : null}
              {!result.tier && (
                <> <Link href="/rank" className="font-medium text-[var(--accent)] hover:underline">A few duels will place it properly →</Link></>
              )}
            </div>
          )}
          {result && saved && saved !== '=' && ranking.tiers[key] && (
            <QuickPlace
              gameKey={key}
              title={title}
              strong={saved === '++'}
              tiers={ranking.tiers}
              duels={ranking.duels}
              nameOf={nameOf}
              onAnswered={reloadRanking}
            />
          )}
        </div>

        <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-col gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">Lists</p>
          <BacklogListChips
            lists={backlog.listsFor(game.platform, title)}
            onToggle={list => backlog.toggleOrAdd({ platform: game.platform, gameName: title, gameUrl: game.gameUrl, list })}
            disabled={backlog.items === null}
            gameName={title}
          />
        </div>

        {game.players.length > 0 && (
          <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-col">
            <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mb-2">Players</p>
            {game.players.map(name => (
              <PlayerRow
                key={name}
                platform={game.platform}
                name={name}
                stat={statOf(name)}
                samples={opponents.byPlatform?.[game.platform]?.[name]?.responseSamples ?? []}
                tags={tagsOf(name)}
                allTags={allTags}
                onSaveTags={tags => opponents.saveTags(game.platform, name, tags)}
              />
            ))}
          </div>
        )}

        <TurnsSection gameId={game.id} />

        {error && <p className="px-4 pb-2 text-xs text-red-600">⚠ {error}</p>}
        <div className="px-4 py-3 bg-[var(--bg-muted)] flex items-center justify-end gap-2 sticky bottom-0">
          <button onClick={result ? onDone : onClose} className="text-sm px-3 py-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            {result ? 'Done' : 'Skip'}
          </button>
          {!result && (
            <button
              onClick={save}
              disabled={saving}
              className="text-sm font-semibold px-4 py-1.5 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// Offered when a game ends: a bar under the top menu, floating over the page (so it
// never pushes anything around) like the note banner, which it gives way to
export function AfterGameBanner({ game, remaining, onOpen, onDismiss, onDismissAll }: {
  game: ReviewGame
  remaining: number
  onOpen: () => void
  onDismiss: () => void
  onDismissAll: () => void
}) {
  // floats below the top menu, whose height is not a constant (it wraps on a narrow phone)
  const [topOffset, setTopOffset] = useState(0)
  useEffect(() => {
    const nav = document.getElementById('app-top-nav')
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing to the menu's own rendered height, an external DOM read
    setTopOffset(nav?.getBoundingClientRect().height ?? 0)
    if (!nav || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setTopOffset(nav.getBoundingClientRect().height))
    observer.observe(nav)
    return () => observer.disconnect()
  }, [])
  return (
    // z-[35]: above the Active page's sticky toolbar (z-30) and below the detail panel (z-40)
    <div
      role="status"
      style={{ top: topOffset }}
      className="fixed left-0 right-0 z-[35] bg-[var(--accent-tint)] border-b border-[var(--accent-border-hover)] shadow-sm"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 sm:px-5 py-2">
        {/* Opens the finished table in a new tab to look at the final position; the banner stays here, so "Rate it" is still one click away */}
        <a
          href={game.gameUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the finished game to check the final position"
          className="flex-1 min-w-[10rem] text-sm text-[var(--text-secondary)] truncate hover:underline"
        >
          ✅ <b className="text-[var(--text-primary)]">{game.gameType || game.gameName}</b> finished{remaining > 1 ? ` · 1 of ${remaining}` : ''} <span aria-hidden className="text-[var(--text-tertiary)]">↗</span>
        </a>
        <div className="flex items-center gap-3 text-xs">
          {remaining > 1 && <button onClick={onDismissAll} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline">Dismiss all {remaining}</button>}
          <button onClick={onOpen} className="font-semibold px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">Rate it</button>
          <button onClick={onDismiss} aria-label="Dismiss" className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-sm leading-none px-1">✕</button>
        </div>
      </div>
    </div>
  )
}
