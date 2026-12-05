'use client'
import { useState } from 'react'
import { Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import type { StartedGame } from '@/lib/startedGames/diff'
import { startedRows } from '@/lib/startedGames/view'
import type { Game } from '@/lib/types'
import GameLink from './GameLink'

const SHOWN = 8

// "today 14:32", "yesterday 09:10", "3 Dec 18:45" — when the dashboard noticed it
export function startedLabel(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000)
  if (days === 0) return `today ${time}`
  if (days === 1) return `yesterday ${time}`
  return `${at.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

// The games that started, newest first — most usefully the lobbies that were
// waiting for players and have begun since. The sites rarely say when a table
// started, so this is mostly when the dashboard noticed, which only goes back to
// when it began recording; for the running games a site does date (BGA,
// Boardgamers, 18xx, Hansa, BoardTogether, TableTapas) those since yesterday are
// added too, from the site's own time.
export default function RecentlyStarted({ games: recorded, active, platforms }: { games: StartedGame[] | null; active: Pick<Game, 'id' | 'platform' | 'gameName' | 'gameType' | 'gameUrl' | 'pending' | 'startedAt' | 'createdAt'>[] | null; platforms: Platform[] }) {
  const [onlyWaiting, setOnlyWaiting] = useState(false)
  const [showAll, setShowAll] = useState(false)
  if (recorded === null) return null
  const games = startedRows(recorded, active ?? [])

  const inView = games.filter(g => platforms.includes(g.platform))
  const list = onlyWaiting ? inView.filter(g => g.wasWaiting) : inView
  const shown = showAll ? list : list.slice(0, SHOWN)

  return (
    <section className="mb-5" aria-label="Recently started games">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
          Recently started · {list.length}
        </h2>
        {inView.some(g => g.wasWaiting) && (
          <button
            onClick={() => { setOnlyWaiting(w => !w); setShowAll(false) }}
            aria-pressed={onlyWaiting}
            title="Only games that were waiting for players when they were last seen"
            className={`shrink-0 whitespace-nowrap text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors
              ${onlyWaiting ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]'}`}>
            Were waiting
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <p className="text-xs text-[var(--text-tertiary)]">
          {games.length === 0
            ? 'No starts recorded yet. From now on, every lobby that fills up and begins — and every game that shows up running — is listed here with when it was noticed.'
            : 'No started games match.'}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {shown.map(g => (
            <div key={g.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <span title={PLATFORM_LABELS[g.platform]} className={`shrink-0 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${BADGE_COLORS[g.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
                {PLATFORM_SHORT_LABELS[g.platform]}
              </span>
              <span className="min-w-0 flex-1 text-sm font-medium text-[var(--text-primary)] break-words">{g.gameName}</span>
              {g.wasWaiting && <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent)]">was waiting</span>}
              <span className="shrink-0 text-xs text-[var(--text-tertiary)]" title={new Date(g.at).toLocaleString()}>
                {g.created ? 'created' : 'started'} {startedLabel(g.at)}
              </span>
              <GameLink url={g.gameUrl} platform={g.platform} />
            </div>
          ))}
          {list.length > SHOWN && (
            <button onClick={() => setShowAll(s => !s)} className="self-start text-xs font-medium text-[var(--accent)] hover:underline py-1">
              {showAll ? 'Show fewer' : `Show all ${list.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
