'use client'
import { useState } from 'react'
import { BacklogItem } from '@/lib/backlog/list'
import { PlayedGame } from '@/lib/backlog/played'
import { WILDCARD_HINTS, WILDCARD_LABELS, WILDCARD_MODES, WildcardMode, pickWildcard } from '@/lib/backlog/wildcard'
import type { RankInfo } from '@/hooks/useRankLookup'
import RankChip from './RankChip'

// Now and then let the app pick a game instead of reaching for the
// best-rated one. Optional by design: it only suggests, nothing is locked.
// `items` is every game it may pick from (see wildcardPool), not one list.
export default function WildcardPicker({ items, played, rankOf }: {
  items: BacklogItem[]
  played: PlayedGame[]
  rankOf: (item: BacklogItem) => RankInfo | undefined
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<WildcardMode | null>(null)
  const [pick, setPick] = useState<BacklogItem | null>(null)

  // With one game or none there is nothing to choose between
  if (items.length < 2) return null

  const draw = (m: WildcardMode, skip?: string[]) => {
    setMode(m)
    setPick(pickWildcard(m, { items, rankOf, played, skip }))
  }

  return (
    <div className="mb-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5" data-testid="wildcard-picker">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        🎲 Pick one for me {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Wildcard mode">
            {WILDCARD_MODES.map(m => (
              <button
                key={m}
                onClick={() => draw(m)}
                aria-pressed={mode === m}
                title={WILDCARD_HINTS[m]}
                className={`text-xs px-3 py-1 rounded-full font-medium border transition-colors ${mode === m
                  ? 'bg-[var(--text-primary)] text-[var(--bg-surface)] border-transparent'
                  : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`}
              >
                {WILDCARD_LABELS[m]}
              </button>
            ))}
          </div>
          {mode && <p className="text-[11px] text-[var(--text-tertiary)]">{WILDCARD_HINTS[mode]}</p>}
          {pick && mode && (
            <div className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--bg-muted)] px-2.5 py-2" data-testid="wildcard-pick">
              <span className="text-sm font-medium text-[var(--text-primary)]">{pick.gameName}</span>
              <RankChip info={rankOf(pick)} />
              {/* A game that is only ranked has no known place to start it */}
              {pick.playUrl && (
                <a
                  href={pick.playUrl}
                  target={pick.platform === 'bga' ? '_self' : '_blank'}
                  rel="noopener noreferrer"
                  className="text-xs font-medium px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] whitespace-nowrap"
                >
                  Play ↗
                </a>
              )}
              <button
                onClick={() => draw(mode, [pick.id])}
                className="text-xs px-2 py-1 rounded-md border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]"
              >
                Another
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
