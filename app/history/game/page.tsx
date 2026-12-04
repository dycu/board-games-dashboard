'use client'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { FinishedGame, Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { useActiveSnapshot } from '@/hooks/useActiveSnapshot'
import { useBacklog } from '@/hooks/useBacklog'
import { useNotes } from '@/hooks/useNotes'
import { useReminderHides } from '@/hooks/useReminderHides'
import { isHidden } from '@/lib/backlog/longNotPlayed'
import { playedKey } from '@/lib/backlog/played'
import { gameStats, gamesOf } from '@/lib/gameStats'
import { placeLabel, withEloDeltas } from '@/lib/results'
import { formatTimeAgo } from '@/lib/connectors/utils'
import TopNav from '@/components/TopNav'
import GameLink, { playedGameUrl, SMALL_BUTTON } from '@/components/GameLink'
import BacklogListChips from '@/components/BacklogListChips'
import PlayerHoverCard from '@/components/PlayerHoverCard'
import InviteAgainButton from '@/components/InviteAgainButton'
import TagEditor from '@/components/TagEditor'
import { useGameTagsContext } from '@/components/GameTagsProvider'
import { gameTagsOf, allGameTags } from '@/lib/gameTags/match'
import VariantTag from '@/components/VariantTag'
import EloChart from '@/components/EloChart'
import Pagination, { usePagination } from '@/components/Pagination'

const RESULT_STYLE = {
  won: 'bg-green-50 text-green-700',
  lost: 'bg-[var(--bg-muted)] text-[var(--text-secondary)]',
  draw: 'bg-sky-50 text-sky-700',
  coop: 'bg-violet-50 text-violet-700',
  solo: 'bg-amber-50 text-amber-700',
} as const

const fmtDate = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))

function days(n: number): string {
  if (n < 1) return `${Math.max(1, Math.round(n * 24))}h`
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} days`
}

function Stat({ value, label, accent }: { value: React.ReactNode; label: string; accent?: string }) {
  return (
    <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-default)] px-3 py-2">
      <div className={`text-lg font-semibold tabular-nums ${accent ?? 'text-[var(--text-primary)]'}`}>{value}</div>
      <div className="text-[11px] text-[var(--text-tertiary)]">{label}</div>
    </div>
  )
}

function GameHistory() {
  const router = useRouter()
  const params = useSearchParams()
  const platform = (params.get('platform') ?? '') as Platform
  const name = params.get('name') ?? ''
  const keyParam = params.get('key') ?? ''

  const finished = useFinishedGamesData()
  const backlog = useBacklog()
  const gameTags = useGameTagsContext()
  const { notes } = useNotes()
  const reminders = useReminderHides()
  // Hiding happens on the Backlog's "Long not played" list, where a hidden
  // game no longer shows; this page is the one place to bring it back
  const reminderKey = playedKey({ platform, gameName: name })
  const hiddenUntil = useMemo(() => {
    const hides = reminders.hides
    // eslint-disable-next-line react-hooks/purity -- snoozes last days; as of whenever the hides last changed is close enough
    return hides && isHidden(hides, reminderKey, Date.now()) ? hides[reminderKey] : null
  }, [reminders.hides, reminderKey])

  // BGA can list every game of one game since the account began; elsewhere
  // only what the general history fetch got
  const [full, setFull] = useState<FinishedGame[] | null>(null)
  const [fullError, setFullError] = useState<string | null>(null)
  const fromHistory = useMemo(
    () => gamesOf(finished.data?.games ?? [], platform, name),
    [finished.data, platform, name],
  )
  // Links from places that don't know BGA's game id (e.g. the chart) find it here
  const key = keyParam || fromHistory.find(g => g.gameKey)?.gameKey || ''

  useEffect(() => {
    if (platform !== 'bga' || !key) return
    let cancelled = false
    fetch(`/api/game-history?platform=bga&key=${encodeURIComponent(key)}`)
      .then(r => r.json())
      .then(json => {
        if (cancelled) return
        if (json.error) setFullError(json.error)
        else setFull((json.games as (Omit<FinishedGame, 'completedAt'> & { completedAt: string })[]).map(g => ({ ...g, completedAt: new Date(g.completedAt) })))
      })
      .catch(e => { if (!cancelled) setFullError(String(e)) })
    return () => { cancelled = true }
  }, [platform, key])

  const games = useMemo(
    () => withEloDeltas(full ?? fromHistory).sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime()),
    [full, fromHistory],
  )
  const stats = useMemo(() => gameStats(games), [games])
  const paging = usePagination(games, 25, `${platform}|${name}`)

  const activeGames = useActiveSnapshot() // running now, from the server: the same on every device
  const running = useMemo(() => (activeGames ?? []).filter(g =>
    g.platform === platform && (g.gameType || g.gameName).toLowerCase() === name.toLowerCase()), [activeGames, platform, name])

  // GameLink above only opens an existing game (BGA's panel, or elsewhere the
  // most recent table) — some platforms (Rally among them) have no such page
  // to link to until a game exists, leaving no way to start a new one from
  // here. The catalog lookup (the same one Find a game and the backlog use)
  // gives this page's own "New game" link regardless of platform.
  const [newGameUrl, setNewGameUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!platform || !name) return
    let cancelled = false
    fetch(`/api/game-search?q=${encodeURIComponent(name)}`)
      .then(r => r.json())
      .then((json: { results: { platform: string; matches: { name: string; url: string }[] }[] }) => {
        if (cancelled) return
        const url = json.results.find(r => r.platform === platform)?.matches[0]?.url
        setNewGameUrl(url ?? null)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [platform, name])

  const latest = games[0]
  const latestUrl = latest ? playedGameUrl(latest) : null
  // On BGA, playedGameUrl(latest) already is the game's gamepanel — the same
  // place newGameUrl resolves to — so showing both as separate buttons was
  // just the one "create a game" link twice. Compared by path+query, not the
  // full URL, since the catalog's en.boardgamearena.com and the table's own
  // boardgamearena.com host the same gamepanel.
  const normalizedPath = (url: string) => { try { const u = new URL(url); return u.pathname + u.search } catch { return url } }
  const newGameIsDuplicate = !!latestUrl && !!newGameUrl && normalizedPath(newGameUrl) === normalizedPath(latestUrl)
  // Invite again hands off to creating a game, so it needs the catalog's
  // "new game" link. latestUrl is only a stand-in on BGA, where it already is
  // the gamepanel; elsewhere it is the last played table, which would open that
  // old game instead of a new one — so no invite until the catalog link is known.
  const inviteUrl = newGameUrl ?? (platform === 'bga' ? latestUrl : null)
  const loading = (platform === 'bga' && key && !full && !fullError) || (!finished.data && finished.isLoading)
  const source = full
    ? `Every ${PLATFORM_LABELS[platform]} game of it since your account began`
    : fromHistory.length
      ? `From your recent ${PLATFORM_LABELS[platform] ?? platform} history, so older games may be missing`
      : null

  // This page is linked from the Active board, Backlog and History overview
  // alike — going back should return wherever the click actually came from,
  // not always the same fixed page. Opened directly (no history in this tab,
  // e.g. a new tab) falls back to the overview instead of leaving the app.
  const goBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) router.back()
    else router.push('/overview')
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={loading ? <span className="animate-pulse">Loading…</span> : undefined} />
      <div className="flex-1 overflow-y-auto p-5 max-w-5xl mx-auto w-full">
        <button onClick={goBack} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">← Back</button>

        <div className="flex flex-wrap items-center gap-2 mt-2 mb-1">
          <span title={PLATFORM_LABELS[platform]} className={`shrink-0 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${BADGE_COLORS[platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
            {PLATFORM_SHORT_LABELS[platform] ?? platform}
          </span>
          <h1 className="text-xl font-semibold text-[var(--text-primary)] mr-2">{name}</h1>
          {latest && latestUrl && <GameLink url={latestUrl} platform={platform} />}
          {newGameUrl && !newGameIsDuplicate && (
            <a href={newGameUrl} target={platform === 'bga' ? '_self' : '_blank'} rel="noopener noreferrer" title="Start a new game" className={SMALL_BUTTON}>
              New game ↗
            </a>
          )}
          {inviteUrl && <InviteAgainButton platform={platform} gameName={name} url={inviteUrl} />}
          {backlog.items && (
            <BacklogListChips
              lists={backlog.listsFor(platform, name)}
              disabled={backlog.isAdding(platform, name)}
              onToggle={list => backlog.toggleOrAdd({ platform, gameName: name, gameUrl: latest?.gameUrl, list })}
            />
          )}
        </div>
        {hiddenUntil !== null && (
          <div className="flex items-center gap-2 mb-1 text-xs text-[var(--text-tertiary)]">
            <span>{hiddenUntil === 0 ? 'Hidden from reminders' : `Snoozed in reminders until ${new Date(hiddenUntil).toLocaleDateString()}`}</span>
            <button onClick={() => reminders.restore(reminderKey)} className={SMALL_BUTTON}>Restore</button>
          </div>
        )}
        {/* The only place a title's own tags (e.g. "live") can be added or
            removed — everywhere else (dashboard, History list, Backlog)
            just shows and filters by whatever's set here. */}
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs text-[var(--text-tertiary)]">Tags:</span>
          <TagEditor
            tags={gameTagsOf(gameTags.byPlatform, platform, name)}
            suggestions={allGameTags(gameTags.byPlatform)}
            onSave={tags => gameTags.saveTags(platform, name, tags)}
          />
        </div>
        {source && <p className="text-xs text-[var(--text-tertiary)] mb-4">{source}{fullError && ` (full history unavailable: ${fullError})`}</p>}

        {games.length === 0 ? (
          !loading && <p className="text-sm text-[var(--text-tertiary)] py-8">No finished games of {name} found.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 mb-4">
              <Stat value={stats.plays} label="games played" />
              {stats.last && <Stat value={formatTimeAgo(stats.last)} label={`last, ${fmtDate(stats.last)}`} />}
              {stats.first && <Stat value={fmtDate(stats.first)} label="first" />}
              {stats.winRate !== null && <Stat value={`${Math.round(stats.winRate * 100)}%`} label={`won (${stats.results.won}–${stats.results.lost})`} accent="text-green-700" />}
              {stats.results.coop > 0 && <Stat value={stats.results.coop} label="co-op games" />}
              {stats.results.solo > 0 && <Stat value={stats.results.solo} label="solo games" />}
              {stats.avgRank !== null && <Stat value={stats.avgRank.toFixed(1)} label="average place" />}
              {stats.eloNow !== null && <Stat value={stats.eloNow} label={`ELO now (best ${stats.eloBest})`} />}
              {stats.avgDurationDays !== null && <Stat value={days(stats.avgDurationDays)} label="average length" />}
              {stats.usualPlayerCount !== null && <Stat value={stats.usualPlayerCount} label="usual players" />}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 mb-5 items-start">
              <EloChart series={stats.eloSeries} />
              {stats.opponents.length > 0 && (
                <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-default)] p-3 lg:col-start-2">
                  <div className="text-[11px] text-[var(--text-tertiary)] mb-1">Most played opponents · you–them</div>
                  <ul className="text-sm">
                    {stats.opponents.slice(0, 8).map(o => (
                      <li key={o.name} className="flex justify-between gap-2 py-0.5">
                        <PlayerHoverCard platform={platform} name={o.name} className="truncate text-[var(--text-primary)]" />
                        <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">{o.games}× · {o.iWon}–{o.theyWon}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}

        {running.length > 0 && (
          <section className="mb-5">
            <h2 className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mb-2">Going now · {running.length}</h2>
            <div className="flex flex-col gap-1.5">
              {running.map(g => (
                <a key={g.id} href={g.gameUrl} target={platform === 'bga' ? '_self' : '_blank'} rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3 py-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-border-hover)] text-sm">
                  <span className="truncate text-[var(--text-primary)]">{g.gameName}</span>
                  {g.variant && <VariantTag variant={g.variant} />}
                  <span className="text-xs text-[var(--text-tertiary)]">{g.myTurn ? 'your turn' : `waiting for ${g.currentPlayer ?? 'others'}`} · {g.lastMoveAgo}</span>
                  {notes[g.id] && <span className="text-xs italic text-[var(--text-secondary)] truncate">✎ {notes[g.id]}</span>}
                </a>
              ))}
            </div>
          </section>
        )}

        {games.length > 0 && (
          <section>
            <h2 className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mb-2">Games · {games.length}</h2>
            <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-default)] overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-[var(--text-tertiary)] text-left">
                    <th className="font-medium px-3 py-2">Finished</th>
                    <th className="font-medium px-3 py-2">Result</th>
                    <th className="font-medium px-3 py-2 text-right">Score</th>
                    <th className="font-medium px-3 py-2">Opponents</th>
                    <th className="font-medium px-3 py-2 text-right">ELO</th>
                    <th className="font-medium px-3 py-2 text-right">Length</th>
                    <th className="font-medium px-3 py-2 text-right">Turns</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {paging.pageItems.map(g => {
                    const place = placeLabel(g)
                    const len = g.startedAt ? (g.completedAt.getTime() - new Date(g.startedAt).getTime()) / 86_400_000 : null
                    return (
                      <tr key={g.id} className="border-t border-[var(--border-subtle)]">
                        <td className="px-3 py-1.5 whitespace-nowrap text-[var(--text-secondary)]">{g.completedAt.getTime() > 0 ? fmtDate(g.completedAt) : '—'}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          {g.result && place ? (
                            <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${RESULT_STYLE[g.result]}`}>{g.result === 'won' ? '🏆 ' : ''}{place}</span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">{g.score ?? '—'}</td>
                        <td className="px-3 py-1.5 text-[var(--text-secondary)] min-w-[10rem]">
                          {g.opponents && g.opponents.length > 0
                            ? g.opponents.map((o, i) => (
                              <span key={o.name}>
                                {i > 0 && ', '}
                                <PlayerHoverCard platform={platform} name={o.name} />
                              </span>
                            ))
                            : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap text-[var(--text-secondary)]">
                          {g.elo !== undefined ? <>{g.elo}{g.eloDelta ? <span className={g.eloDelta > 0 ? ' text-green-700' : ' text-red-600'}> ({signed(g.eloDelta)})</span> : null}</> : '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right whitespace-nowrap text-[var(--text-secondary)]">{len !== null && len >= 0 ? days(len) : '—'}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">{g.turns ?? '—'}</td>
                        <td className="px-3 py-1.5 text-right">
                          <a href={g.gameUrl} target={platform === 'bga' ? '_self' : '_blank'} rel="noopener noreferrer" className={SMALL_BUTTON}>View →</a>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination pagination={paging} label="Finished games" className="mt-3" />
          </section>
        )}
      </div>
    </div>
  )
}

// useSearchParams needs a Suspense boundary for the static build
export default function GameHistoryPage() {
  return (
    <Suspense>
      <GameHistory />
    </Suspense>
  )
}
