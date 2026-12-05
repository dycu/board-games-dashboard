'use client'
import { useEffect, useMemo } from 'react'
import { Game, Tournament, PLATFORM_LABELS } from '@/lib/types'
import { BacklogList } from '@/lib/backlog/list'
import { formatDuration, formatTimeRemaining } from '@/lib/connectors/utils'
import { formatDurationShort } from '@/lib/waitScale'
import { sampleTier } from '@/lib/sampleConfidence'
import { useFinishedSnapshot } from '@/hooks/useFinishedSnapshot'
import { usePlayedGames } from '@/hooks/usePlayedGames'
import { useSlidePanel } from '@/hooks/useSlidePanel'
import { useRanking } from '@/hooks/useRanking'
import { playedKey } from '@/lib/backlog/played'
import { Tier, bandLabel } from '@/lib/ranking/rating'
import type { RatedGame } from '@/lib/ranking/rating'
import TierBadge from './TierBadge'
import { gamesOf, gameStats, gameHistoryHref } from '@/lib/gameStats'
import { gamesWith, globalOpponents, medianResponseSeconds, playerHref } from '@/lib/opponents/stats'
import { Badge, BacklogBadge, GameTagBadge, TournamentBadge, NoteEditor, TableLabelEditor, PriorityButton, openTarget, isOpponentSlow, GameItemProps, Priority } from './GameCard'
import { headline, progressLabel, ProgressBasis } from './ProgressBar'
import { TableMovesView, useTableMoves, summarizeMoves } from './TableMovesPopup'
import { useOpponentsContext } from './OpponentsProvider'
import BacklogListChips from './BacklogListChips'
import TagEditor from './TagEditor'
import EloChart from './EloChart'
import PlayerAvatar from './PlayerAvatar'
import VariantTag from './VariantTag'
import InviteAgainButton from './InviteAgainButton'
import NextGameNotes from './NextGameNotes'
import { useNewGameUrl } from '@/hooks/useNewGameUrl'
import HistoryLink from './HistoryLink'
import { playedGameUrl } from './GameLink'

export interface GameDetailPanelProps {
  game: Game
  onClose: () => void
  onOpen: () => void // the same handler as the card's link: marks the game opened
  priority: Priority
  onCyclePriority: (id: string) => void
  note?: string
  onSaveNote?: GameItemProps['onSaveNote']
  tableLabel?: string
  onSaveTableLabel?: GameItemProps['onSaveTableLabel']
  now: number
  opponentSlowDays: number
  deadlineSoonHours: number
  tournament?: Tournament
  backlogLists: BacklogList[]
  onToggleBacklogList: (list: BacklogList) => void
  backlogBusy?: boolean
  gameTags: string[]
  allTags: string[]
  onSaveTags: (tags: string[]) => void
  // my other running tables of the same title, with their table labels, so they can be told apart
  siblings?: Game[]
  tableLabels?: Record<string, string>
  onSelectGame?: (id: string) => void
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-baseline justify-between gap-2 text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
        <span>{title}</span>
        {aside && <span className="normal-case tracking-normal font-medium">{aside}</span>}
      </h3>
      {children}
    </section>
  )
}

function Fact({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div className="rounded-lg bg-[var(--bg-muted)] px-3 py-2">
      <div className="text-base font-semibold tabular-nums text-[var(--text-primary)]">{value}</div>
      <div className="text-[11px] text-[var(--text-tertiary)]">{label}</div>
    </div>
  )
}

// How long finished games of this type took (the sample the estimate is built
// from), with where this game is now marked on it. Up to 30 games each get a dot
// (they stack where they sit close together), more become bars with their counts;
// either way there is a labelled axis and the marker says what it is.
const DOT_LIMIT = 30

export function stackDots(xs: number[], minGap: number): number[] {
  // row for each dot (0 = bottom), in the order given: the first row where it clears the previous dot there
  const lastX: number[] = []
  return xs.map(x => {
    let row = lastX.findIndex(l => x - l >= minGap)
    if (row === -1) row = lastX.length
    lastX[row] = x
    return row
  })
}

function SamplesChart({ game }: { game: Game }) {
  const progress = game.progress
  if (!progress || progress.samples.length < 3) return null
  const values = [...progress.samples].sort((a, b) => a - b)
  const here = progress.turnsSoFar
  const lo = Math.min(values[0], here), hi = Math.max(values[values.length - 1], here)
  const span = Math.max(1, hi - lo)
  const W = 300, H = 92, LEFT = 8, RIGHT = 8, TOP = 22, AXIS_Y = 66
  const plotW = W - LEFT - RIGHT
  const x = (v: number) => LEFT + ((v - lo) / span) * plotW
  const tickLabel = (v: number) => (progress.timeBased ? formatDurationShort(v) : String(Math.round(v)))
  const fmt = (v: number) => (progress.timeBased ? formatDuration(v) : String(Math.round(v)))
  const ticks = [0, 1 / 3, 2 / 3, 1].map(f => lo + span * f)
  const markerX = x(here)
  const labelRight = markerX > W * 0.6
  const manyGames = values.length > DOT_LIMIT

  let marks: React.ReactNode
  if (!manyGames) {
    const xs = values.map(x)
    const rows = stackDots(xs, 9)
    marks = values.map((v, i) => <circle key={i} cx={xs[i]} cy={AXIS_Y - 5 - rows[i] * 9} r={4} style={{ fill: 'var(--text-tertiary)', opacity: 0.75 }} />)
  } else {
    const BINS = 12
    const counts = Array.from({ length: BINS }, () => 0)
    for (const v of values) counts[Math.min(BINS - 1, Math.floor(((v - lo) / span) * BINS))]++
    const top = Math.max(...counts)
    const bw = plotW / BINS
    marks = counts.map((c, i) => c === 0 ? null : (
      <g key={i}>
        <rect x={LEFT + i * bw + 1} y={AXIS_Y - (c / top) * (AXIS_Y - TOP - 10)} width={bw - 2} height={(c / top) * (AXIS_Y - TOP - 10)} rx="2" style={{ fill: 'var(--border-dashed)' }} />
        <text x={LEFT + i * bw + bw / 2} y={AXIS_Y - (c / top) * (AXIS_Y - TOP - 10) - 2} textAnchor="middle" style={{ fill: 'var(--text-tertiary)', fontSize: 8 }}>{c}</text>
      </g>
    ))
  }

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Finished games of this type took ${fmt(lo)} to ${fmt(hi)}; this one is at ${fmt(here)}`}>
        <line x1={LEFT} x2={W - RIGHT} y1={AXIS_Y} y2={AXIS_Y} style={{ stroke: 'var(--border-default)', strokeWidth: 1 }} />
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={x(t)} x2={x(t)} y1={AXIS_Y} y2={AXIS_Y + 3} style={{ stroke: 'var(--border-default)', strokeWidth: 1 }} />
            <text x={x(t)} y={AXIS_Y + 13} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} style={{ fill: 'var(--text-tertiary)', fontSize: 9 }}>{tickLabel(t)}</text>
          </g>
        ))}
        {marks}
        <line x1={markerX} x2={markerX} y1={TOP - 4} y2={AXIS_Y} style={{ stroke: 'var(--accent)', strokeWidth: 2 }} />
        <text x={markerX + (labelRight ? -4 : 4)} y={TOP - 8} textAnchor={labelRight ? 'end' : 'start'} style={{ fill: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>this game · {tickLabel(here)}</text>
      </svg>
      <p className="text-[11px] text-[var(--text-tertiary)]">
        {manyGames ? 'Bars count the finished games of this type' : 'Each dot is a finished game of this type'} ({values.length}) · the line is this game
      </p>
    </div>
  )
}

function ProgressSection({ game }: { game: Game }) {
  const progress = game.progress
  if (!progress) {
    return (
      <Section title="Progress">
        <p className="text-xs text-[var(--text-tertiary)]">
          {game.progressError ? `Couldn't read this game's progress: ${game.progressError}` : 'No estimate yet — it appears once enough finished games of this type are known.'}
        </p>
      </Section>
    )
  }
  const tier = progress.exact ? null : sampleTier(progress.sampleCount)
  return (
    <Section title="Progress" aside={`${tier === 'thin' ? '~' : ''}${progress.percent}%`}>
      <div className={`h-2 rounded-full bg-[var(--bg-muted)] overflow-hidden ${progress.timeBased ? 'opacity-70' : ''}`} role="img" aria-label={progressLabel(game.platform, progress)}>
        <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${progress.percent}%` }} />
      </div>
      <p className="text-xs text-[var(--text-primary)]">{headline(game.platform, progress)}</p>
      {progress.etaSeconds !== undefined && (
        <p className="text-xs text-[var(--text-secondary)]">{progress.etaSeconds === 0 ? 'Any time now' : `About ${formatDuration(progress.etaSeconds)} left`}</p>
      )}
      {tier === 'thin' && <p className="text-xs text-amber-700">Only {progress.sampleCount} finished game{progress.sampleCount === 1 ? '' : 's'} to compare against, so this is a rough estimate.</p>}
      {tier === 'moderate' && <p className="text-xs text-[var(--text-tertiary)]">{progress.sampleCount} finished games to compare against.</p>}
      {!progress.exact && <div className="text-xs"><ProgressBasis platform={game.platform} progress={progress} onLight /></div>}
      <SamplesChart game={game} />
    </Section>
  )
}

const NO_GAMES: never[] = [] // a stable empty list, so memos don't rerun while the history loads

function PlayersSection({ game }: { game: Game }) {
  const { byPlatform, saveTags } = useOpponentsContext()
  // every tag already used for anyone, on any platform, so one made elsewhere can be picked here
  const allPeopleTags = useMemo(
    () => [...new Set(Object.values(byPlatform ?? {}).flatMap(entries => Object.values(entries ?? {}).flatMap(e => e.tags)))].sort(),
    [byPlatform],
  )
  const finished = useFinishedSnapshot() ?? NO_GAMES
  const people = useMemo(() => (byPlatform ? globalOpponents(finished, byPlatform) : []), [finished, byPlatform])
  if (game.players.length === 0) return null
  return (
    <Section title="Players">
      <ul className="flex flex-col gap-1.5">
        {game.players.map(name => {
          const entry = byPlatform?.[game.platform]?.[name]
          const median = entry ? medianResponseSeconds(entry.responseSamples) : null
          const together = gamesWith(finished, game.platform, name).length
          const person = people.find(p => p.platform === game.platform && p.name.toLowerCase() === name.toLowerCase())
          const avatar = game.playerAvatars?.[name] ?? entry?.avatarUrl
          const facts = [
            median !== null ? `typical reply ${formatDuration(median)}` : null,
            together > 0 ? `${together} game${together === 1 ? '' : 's'} together` : null,
            person && person.iWon + person.theyWon > 0 ? `you–them ${person.iWon}–${person.theyWon}` : null,
            game.currentPlayer === name ? 'to move' : null,
          ].filter(Boolean).join(' · ')
          return (
            <li key={name} className="flex items-center gap-2.5 rounded-lg bg-[var(--bg-muted)] px-3 py-2">
              {avatar ? <PlayerAvatar url={avatar} size={28} className="rounded-full" /> : (
                <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--accent-tint)] text-xs font-bold text-[var(--accent)]">{name.slice(0, 1).toUpperCase()}</span>
              )}
              <div className="min-w-0 flex-1">
                <a href={playerHref(game.platform, name)} className="block truncate text-sm text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline">{name}</a>
                {facts && <div className="text-[11px] text-[var(--text-tertiary)]">{facts}</div>}
                <div className="mt-1">
                  <TagEditor tags={entry?.tags ?? []} suggestions={allPeopleTags} onSave={tags => saveTags(game.platform, name, tags)} />
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

const CONFIDENCE_DOTS = { low: '●○○', medium: '●●○', high: '●●●' } as const

interface GameRank {
  loaded: boolean
  tier?: Tier
  rated?: RatedGame
  total: number // games ranked
  played: boolean // has a finished game, so it can be ranked
}

// This title's tier and place in my own ranking (the Rank tab). Loaded only while
// the panel is open — the ranking and the played-games list it ranks among aren't
// needed anywhere else on the Active page.
function useGameRank(game: Game): GameRank {
  const { games: played } = usePlayedGames()
  const keys = useMemo(() => played.map(playedKey), [played])
  const ranking = useRanking(keys)
  const key = playedKey(game)
  return { loaded: !!ranking.state, tier: ranking.tiers[key], rated: ranking.byKey.get(key), total: ranking.rated.length, played: keys.includes(key) }
}

function RankScore({ rank }: { rank: GameRank }) {
  const { rated } = rank
  const link = <a href="/rank" className="font-medium text-[var(--accent)] hover:underline">Rank tab →</a>

  let body: React.ReactNode
  if (!rank.loaded) body = <span className="text-[var(--text-tertiary)]">Loading your ranking…</span>
  else if (rated) {
    body = (
      <>
        {rank.tier && <TierBadge tier={rank.tier} />}
        <span className="font-semibold text-[var(--text-primary)]" title="Score from your pairwise ranking, 1–10">★ {rated.score.toFixed(1)}</span>
        <span className="text-[var(--text-secondary)]" title={rated.band && rated.band.size > 1 ? `Shares its place with ${rated.band.size - 1} other game${rated.band.size === 2 ? '' : 's'} the duels can't tell apart yet (ranks ≈ #${rated.band.first}–#${rated.band.last})` : undefined}>{rated.band && rated.band.size === 1 ? `${bandLabel(rated)} · rank #${rated.rank}` : bandLabel(rated)} · {rank.total} ranked</span>
        <span className="text-[var(--text-tertiary)]" title={`${rated.duels} duels`}>{CONFIDENCE_DOTS[rated.confidence]}</span>
      </>
    )
  } else if (rank.played) body = <span className="text-[var(--text-secondary)]">Not ranked yet</span>
  else body = <span className="text-[var(--text-secondary)]">Finish a game of it to rank it</span>

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs" data-testid="rank-score">
      {body}
      <span className="ml-auto">{link}</span>
    </div>
  )
}

// What the finished games of this title say, from the server's copy of the history
// (the same on every device) — the full BGA history is on the title's own page
function TitleHistory({ game, rank }: { game: Game; rank: GameRank }) {
  const title = game.gameType || game.gameName
  const finished = useFinishedSnapshot() ?? NO_GAMES
  const stats = useMemo(() => gameStats(gamesOf(finished, game.platform, title)), [finished, game.platform, title])
  const href = gameHistoryHref({ platform: game.platform, gameName: game.gameName, gameType: game.gameType, gameKey: game.gameKey })
  return (
    <details open className="group">
      <summary className="flex cursor-pointer list-none items-baseline justify-between gap-2 text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
        <span>This title</span>
        <span className="normal-case tracking-normal font-medium">{stats.plays > 0 ? `${stats.plays} played${stats.winRate !== null ? ` · ${Math.round(stats.winRate * 100)}% won` : ''}` : 'none finished yet'}</span>
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        <RankScore rank={rank} />
        {stats.plays > 0 ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Fact value={stats.plays} label="finished" />
              {stats.winRate !== null && <Fact value={`${stats.results.won}–${stats.results.lost}`} label="won–lost" />}
              {stats.avgDurationDays !== null && <Fact value={`${stats.avgDurationDays < 10 ? stats.avgDurationDays.toFixed(1) : Math.round(stats.avgDurationDays)}d`} label="average length" />}
            </div>
            <EloChart series={stats.eloSeries} />
          </>
        ) : (
          <p className="text-xs text-[var(--text-tertiary)]">No finished games of {title} in the cached history yet.</p>
        )}
        <a href={href} className="self-start text-xs font-medium text-[var(--accent)] hover:underline">Full history →</a>
      </div>
    </details>
  )
}

function MovesSection({ game }: { game: Game }) {
  const moves = useTableMoves(game.id)
  const summary = useMemo(() => summarizeMoves(moves.days), [moves.days])
  return (
    <Section title="Moves per day" aside={summary ? `${summary.total} so far` : undefined}>
      <TableMovesView {...moves} />
      {summary && (
        <p className="text-xs text-[var(--text-secondary)]">
          You made {summary.mine} ({Math.round((summary.mine / summary.total) * 100)}%), others {summary.others}. About {summary.perActiveDay} a day on the days it moved; busiest was {summary.busiest.date.slice(5)} with {summary.busiest.count}.
        </p>
      )}
    </Section>
  )
}

function SiblingsSection({ game, siblings, tableLabels, onSelect }: { game: Game; siblings: Game[]; tableLabels: Record<string, string>; onSelect?: (id: string) => void }) {
  if (siblings.length === 0 || !onSelect) return null
  const title = game.gameType || game.gameName
  return (
    <Section title={`Other tables of ${title}`} aside={String(siblings.length)}>
      <ul className="flex flex-col gap-1.5">
        {siblings.map(s => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onSelect(s.id)}
              className="flex w-full items-center gap-2 rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-left text-xs hover:bg-[var(--bg-muted-hover)]"
            >
              {tableLabels[s.id] && <span className="shrink-0 rounded bg-[var(--accent)] px-1.5 py-0.5 text-[11px] font-semibold text-white">{tableLabels[s.id]}</span>}
              <span className="min-w-0 flex-1 truncate text-[var(--text-primary)]">{s.players.length > 0 ? `with ${s.players.join(', ')}` : s.gameName}</span>
              <span className={s.myTurn ? 'shrink-0 font-semibold text-[var(--accent)]' : 'shrink-0 text-[var(--text-tertiary)]'}>{s.myTurn ? 'Your turn' : 'Waiting'}</span>
              <span className="shrink-0 text-[var(--text-tertiary)]">{s.lastMoveAgo}</span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function TournamentSection({ tournament }: { tournament: Tournament }) {
  const played = tournament.encountersPlayed, total = tournament.encountersTotal
  return (
    <Section title="Tournament">
      <div className="rounded-lg bg-[var(--bg-muted)] px-3 py-2 text-xs">
        <a href={`/tournaments#${tournament.id}`} className="block truncate text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline">{tournament.name}</a>
        <div className="mt-0.5 text-[var(--text-tertiary)]">
          {[tournament.typeLabel, total > 0 ? `${played} of ${total} of my matches played` : null, tournament.progress !== null ? `${Math.round(tournament.progress * 100)}% through` : null].filter(Boolean).join(' · ')}
        </div>
      </div>
    </Section>
  )
}

export default function GameDetailPanel(props: GameDetailPanelProps) {
  const { game, onClose, onOpen, priority, onCyclePriority, note, onSaveNote, tableLabel, onSaveTableLabel, now, opponentSlowDays, deadlineSoonHours, tournament, backlogLists, onToggleBacklogList, backlogBusy, gameTags, allTags, onSaveTags, siblings = [], tableLabels = {}, onSelectGame } = props
  const { panelRef, requestClose, panelStyle, scrimStyle } = useSlidePanel(onClose)
  const rank = useGameRank(game)
  // Invite again must lead to creating a game, not to this running table: on
  // BGA the game panel does that, elsewhere the catalog's "new game" link
  const catalogNewGameUrl = useNewGameUrl(game.platform, game.gameType || game.gameName, game.platform !== 'bga')
  const inviteUrl = game.platform === 'bga' ? playedGameUrl(game) : catalogNewGameUrl

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true })
    // not while a window on top of it (the note editor) has taken the Escape
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) requestClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [panelRef, requestClose])

  const remaining = game.deadlineAt ? Date.parse(game.deadlineAt) - now : null
  const urgent = remaining !== null && game.myTurn && remaining < deadlineSoonHours * 3600_000
  const slow = isOpponentSlow(game, opponentSlowDays, now)
  const turns = game.progress && !game.progress.timeBased ? game.progress.turnsSoFar : game.progress?.actualTurnsSoFar
  const status = game.pending
    ? (game.currentPlayer ?? 'Waiting to start')
    : game.myTurn ? 'Your turn' : `Waiting for ${game.currentPlayer ?? 'others'}`

  return (
    <div className="fixed inset-0 z-40" data-testid="game-detail">
      <div className="absolute inset-0 bg-black/35" style={scrimStyle} onClick={requestClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-detail-title"
        tabIndex={-1}
        style={panelStyle}
        className="absolute inset-x-0 bottom-0 max-h-[88vh] overscroll-contain overflow-y-auto rounded-t-2xl border-t border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl outline-none sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[460px] sm:rounded-none sm:border-l sm:border-t-0"
      >
        <div className="flex flex-col gap-5 p-4">
          {/* the handle of the bottom sheet on a phone: drag it down to close */}
          <div className="-mb-2 -mt-1 flex justify-center sm:hidden" aria-hidden="true"><span className="h-1 w-10 rounded-full bg-[var(--border-default)]" /></div>
          <header className="flex flex-col gap-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge game={game} />
                  {game.variant && <VariantTag variant={game.variant} />}
                  <TableLabelEditor game={game} label={tableLabel} onSaveLabel={onSaveTableLabel} />
                  {rank.tier && <TierBadge tier={rank.tier} />}
                  <GameTagBadge tags={gameTags} all />
                  <BacklogBadge lists={backlogLists} all />
                  {tournament && <TournamentBadge tournament={tournament} small />}
                </div>
                <h2 id="game-detail-title" className="break-words text-lg font-semibold text-[var(--text-primary)]">{game.gameName}</h2>
              </div>
              <button type="button" onClick={requestClose} aria-label="Close details" className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">✕</button>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className={`font-semibold ${game.myTurn && !game.pending ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}>{status}</span>
              <span className={slow ? 'font-medium text-amber-600' : 'text-[var(--text-tertiary)]'}>{slow ? 'slow opponent · ' : ''}{game.lastMoveAgo}</span>
              {remaining !== null && game.myTurn && (
                <span className={urgent ? 'rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-600' : 'text-[var(--text-tertiary)]'}>
                  ⏱ {remaining > 0 ? `${formatTimeRemaining(Math.round(remaining / 1000))} left` : 'time is up'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <a
                href={game.gameUrl}
                target={openTarget(game)}
                rel="noopener noreferrer"
                onClick={onOpen}
                className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                Open game ↗
              </a>
              <span className="flex items-center gap-2.5 text-base">
                <PriorityButton game={game} priority={priority} onCyclePriority={onCyclePriority} />
                <HistoryLink game={game} className="text-base" />
              </span>
              {!game.pending && inviteUrl && <InviteAgainButton platform={game.platform} gameName={game.gameType || game.gameName} url={inviteUrl} />}
              <span className="ml-auto text-[11px] text-[var(--text-tertiary)]">on {PLATFORM_LABELS[game.platform]}</span>
            </div>
            {!game.pending && <NextGameNotes platform={game.platform} gameName={game.gameType || game.gameName} className="mt-2" />}
          </header>

          <div className="grid grid-cols-3 gap-2">
            <Fact value={game.players.length + 1} label="players" />
            <Fact value={turns ?? '—'} label="turns so far" />
            <Fact value={game.lastMoveAgo.replace(' ago', '')} label="since last move" />
          </div>

          <ProgressSection game={game} />

          <MovesSection game={game} />

          <PlayersSection game={game} />

          <SiblingsSection game={game} siblings={siblings} tableLabels={tableLabels} onSelect={onSelectGame} />

          {tournament && <TournamentSection tournament={tournament} />}

          <Section title="Your note">
            <NoteEditor game={game} note={note} onSaveNote={onSaveNote} />
          </Section>

          <details className="group">
            <summary className="flex cursor-pointer list-none items-baseline justify-between gap-2 text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
              <span>Backlog lists and tags</span>
            </summary>
            <div className="mt-2 flex flex-col gap-3">
              <BacklogListChips lists={backlogLists} onToggle={onToggleBacklogList} disabled={backlogBusy} gameName={game.gameType || game.gameName} className="flex-wrap" />
              <TagEditor tags={gameTags} suggestions={allTags} onSave={onSaveTags} />
            </div>
          </details>

          <TitleHistory game={game} rank={rank} />
        </div>
      </div>
    </div>
  )
}
