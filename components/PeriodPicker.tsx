'use client'
import { PeriodPreset } from '@/lib/summary'
import { PeriodState, dateInput } from '@/hooks/usePeriod'

const PRESETS: [PeriodPreset, string][] = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', '7d'], ['30d', '30d'], ['month', 'Month'], ['all', 'All time'], ['custom', 'Custom']]

const pill = (active: boolean) => `text-xs px-2.5 py-0.5 rounded-full font-medium transition-colors
  ${active ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`

// The preset pills (and the custom date range) — a fragment, so the caller
// decides the row it sits in.
export default function PeriodPicker({ period }: { period: PeriodState }) {
  const { preset, customFrom, customTo, now, choosePreset, chooseCustomFrom, chooseCustomTo } = period
  return (
    <>
      {PRESETS.map(([key, label]) => (
        <button key={key} onClick={() => choosePreset(key)} className={pill(preset === key)}>{label}</button>
      ))}
      {preset === 'custom' && (
        <span className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
          <input type="date" aria-label="From" value={customFrom} max={customTo} onChange={e => chooseCustomFrom(e.target.value)}
            className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-1.5 py-0.5" />
          –
          <input type="date" aria-label="To" value={customTo} min={customFrom} max={dateInput(now)} onChange={e => chooseCustomTo(e.target.value)}
            className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-1.5 py-0.5" />
        </span>
      )}
    </>
  )
}
