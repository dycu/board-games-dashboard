'use client'
import { useEffect } from 'react'
import { TIER_LABELS } from '@/lib/ranking/rating'
import type { TierSample } from '@/lib/ranking/ladder'
import TierBadge from './TierBadge'

// Every game of one tier, best first, with its score and place. Opens over the
// after-game panel, so its backdrop click and Escape must close only this popup.
export default function TierGamesPopup({ sample, nameOf, onClose }: {
  sample: TierSample
  nameOf: (key: string) => string
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation() // the panel under it listens for Escape too
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
      onClick={e => { e.stopPropagation(); onClose() }}
      data-testid="tier-games-popup"
    >
      <div
        role="dialog"
        aria-label={`Games in ${TIER_LABELS[sample.tier]}`}
        className="w-full sm:max-w-md max-h-[75vh] flex flex-col rounded-t-xl sm:rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border-default)]">
          <TierBadge tier={sample.tier} />
          <span className="text-sm font-semibold text-[var(--text-primary)]">{sample.all.length} {sample.all.length === 1 ? 'game' : 'games'}</span>
          <button onClick={onClose} aria-label="Close" className="ml-auto text-[var(--text-tertiary)] hover:text-[var(--text-primary)] px-1">✕</button>
        </div>
        <ul className="overflow-y-auto px-2 py-2 flex flex-col">
          {sample.all.map(g => (
            <li key={g.key} className="flex items-center gap-2 px-2 py-1 text-xs text-[var(--text-secondary)]">
              <span className="flex-1 min-w-0 truncate text-[var(--text-primary)]">{nameOf(g.key)}</span>
              {g.band && <span className="shrink-0 text-[var(--text-tertiary)]">place {g.band.index}</span>}
              <span className="shrink-0 tabular-nums text-[var(--text-tertiary)]">★ {g.score.toFixed(1)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
