'use client'
import { useState } from 'react'
import type { CapacityBand, CapacitySuggestion } from '@/lib/pace/capacity'
import { capacityVerdict } from '@/lib/capacityVerdict'
import type { Game } from '@/lib/types'
import { formatHours } from './charts'

export type CapacityTargets = { medianHours: number; waiting: number }

const MAX_LIMIT = 500
const round1 = (x: number) => Math.round(x * 10) / 10

// 16px on a phone: iOS zooms into any smaller field when it gets focus
const inputClass = 'w-20 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-base sm:text-sm text-[var(--text-primary)]'

// Saved with the Save button (or Enter), not on every keystroke or when the
// field is left — "6" on the way to "60" isn't a limit anyone meant to set
const saveButtonClass = 'text-xs px-3 py-1 rounded-md font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-default'

type SaveState = 'idle' | 'saving' | 'saved'
function SaveStatus({ state }: { state: SaveState }) {
  if (state === 'idle') return null
  return <span className="text-xs text-[var(--text-tertiary)]" aria-live="polite">{state === 'saving' ? 'Saving…' : 'Saved ✓'}</span>
}

// The page's one question — is there room for another game? — with the limit
// it is judged against, and what the history suggests that limit should be
export function CapacityCard({ games, maxGames, suggestion, targets, onSaveLimit, onSaveTargets }: {
  games: Game[] | null
  maxGames: number | null
  suggestion: CapacitySuggestion
  targets: CapacityTargets
  // Resolve to whether the save went through
  onSaveLimit: (maxGames: number | null) => Promise<boolean>
  onSaveTargets: (targets: CapacityTargets) => Promise<boolean>
}) {
  // Bumped when a save fails, remounting the fields so they show the saved
  // values again instead of one that never got saved
  const [resets, setResets] = useState(0)
  const [limitDirty, setLimitDirty] = useState(false)
  const [targetsDirty, setTargetsDirty] = useState(false)
  const [limitState, setLimitState] = useState<SaveState>('idle')
  const [targetsState, setTargetsState] = useState<SaveState>('idle')
  const track = async (saved: Promise<boolean>, setState: (s: SaveState) => void) => {
    setState('saving')
    const ok = await saved
    if (!ok) { setResets(n => n + 1); setState('idle'); return }
    setState('saved')
    setTimeout(() => setState('idle'), 2500)
  }

  // Same wording as the dashboard's header, from the same snapshot of running games
  const verdict = games && capacityVerdict({ games, maxGames: maxGames ?? undefined, erroredPlatforms: [] })

  const commitLimit = (input: HTMLInputElement) => {
    const text = input.value.trim()
    // A number field reads '' for half-typed text ("-", "5e") too — only a
    // field that is really empty means no limit at all
    const next = text === '' && !input.validity.badInput ? null : Number(text)
    if (next !== null && !(text !== '' && Number.isInteger(next) && next >= 1 && next <= MAX_LIMIT)) {
      // Not saved, so don't leave it looking as if it were
      input.value = maxGames === null ? '' : String(maxGames)
      setLimitDirty(false)
      return
    }
    setLimitDirty(false)
    if (next !== maxGames) track(onSaveLimit(next), setLimitState)
  }

  const commitTargets = (form: HTMLFormElement) => {
    const medianInput = form.elements.namedItem('medianHours') as HTMLInputElement
    const waitingInput = form.elements.namedItem('waiting') as HTMLInputElement
    const medianHours = Number(medianInput.value)
    const waiting = Number(waitingInput.value)
    // Number('') is 0, which would pass as a target of 0 waiting
    const filled = [medianInput, waitingInput].every(i => i.value.trim() !== '' && !i.validity.badInput)
    if (!filled || !(medianHours >= 0.1 && medianHours <= 48) || !(Number.isInteger(waiting) && waiting >= 0 && waiting <= 100)) {
      medianInput.value = String(targets.medianHours)
      waitingInput.value = String(targets.waiting)
      setTargetsDirty(false)
      return
    }
    setTargetsDirty(false)
    if (medianHours !== targets.medianHours || waiting !== targets.waiting) track(onSaveTargets({ medianHours, waiting }), setTargetsState)
  }

  return (
    <section className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 mb-4">
      <p className={`text-lg font-semibold ${verdict?.full ? 'text-amber-700' : 'text-[var(--text-primary)]'}`}>
        {verdict ? verdict.text : '…'}
      </p>

      <form noValidate onSubmit={e => { e.preventDefault(); commitLimit(e.currentTarget.elements.namedItem('maxGames') as HTMLInputElement) }}
        className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
        <label className="flex flex-wrap items-center gap-2">
          <span>My limit</span>
          {/* Keyed by the saved value so a save from elsewhere (Use N) resets the field */}
          <input key={`${maxGames ?? 'none'}/${resets}`} name="maxGames" type="number" min={1} max={MAX_LIMIT} step={1}
            aria-label="Game limit" placeholder="none" defaultValue={maxGames ?? ''}
            onInput={() => setLimitDirty(true)} className={inputClass} />
          <span className="text-xs text-[var(--text-tertiary)]">games · leave empty for no limit</span>
        </label>
        <button type="submit" disabled={!limitDirty || limitState === 'saving'} aria-label="Save limit" className={saveButtonClass}>Save</button>
        <SaveStatus state={limitState} />
      </form>

      <div className="mt-3 text-sm text-[var(--text-secondary)]">
        <p>{suggestion.reason}</p>
        {suggestion.kind === 'limit' && suggestion.games !== null && suggestion.games !== maxGames && (
          <button onClick={() => track(onSaveLimit(suggestion.games), setLimitState)}
            className="mt-2 text-xs px-3 py-1 rounded-full font-medium bg-[var(--text-primary)] text-[var(--bg-surface)]">
            Use {suggestion.games}
          </button>
        )}
      </div>

      <form noValidate key={`${targets.medianHours}/${targets.waiting}/${resets}`}
        onSubmit={e => { e.preventDefault(); commitTargets(e.currentTarget) }}
        onInput={() => setTargetsDirty(true)}
        className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[var(--text-secondary)]">
        <span>Keeping up means a typical</span>
        <label className="flex items-center gap-1">
          <input name="waiting" type="number" min={0} max={100} step={1} defaultValue={targets.waiting}
            aria-label="Target games waiting on you" className={inputClass} />
          games waiting on me
        </label>
        <span>and</span>
        <label className="flex items-center gap-1">
          <input name="medianHours" type="number" min={0.1} max={48} step={0.1} defaultValue={targets.medianHours}
            aria-label="Target answer time (hours)" className={inputClass} />
          h to answer
        </label>
        <button type="submit" disabled={!targetsDirty || targetsState === 'saving'} aria-label="Save targets" className={saveButtonClass}>Save</button>
        <SaveStatus state={targetsState} />
      </form>
    </section>
  )
}

// Every load level seen so far, five games wide, and how I kept up at it.
// Thin bands (too few turns or samples to judge) are faded; the band the
// suggestion comes from is highlighted.
export function BandTable({ bands, suggestion }: { bands: CapacityBand[]; suggestion: CapacitySuggestion }) {
  if (bands.length === 0) return null
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs" aria-label="Load bands">
        <thead>
          <tr className="text-left text-[var(--text-secondary)] border-b border-[var(--border-default)]">
            <th className="py-1 font-normal">Games running</th>
            <th className="py-1 pl-3 font-normal text-right">Typically waiting</th>
            <th className="py-1 pl-3 font-normal text-right">Median answer</th>
            <th className="py-1 pl-3 font-normal text-right">Slowest 10%</th>
            <th className="py-1 pl-3 font-normal text-right">Turns</th>
            <th className="py-1 pl-3 font-normal text-right">Samples</th>
          </tr>
        </thead>
        <tbody>
          {bands.map(b => {
            const suggested = suggestion.kind !== 'none' && suggestion.games !== null && b.from <= suggestion.games && suggestion.games <= b.to
            return (
              <tr key={b.from} aria-current={suggested ? 'true' : undefined}
                className={`border-b border-[var(--bg-muted)] ${suggested ? 'bg-[var(--bg-muted)] font-semibold' : ''} ${b.counted ? 'text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'}`}>
                <td className="py-1 whitespace-nowrap">{b.from}–{b.to}</td>
                <td className="py-1 pl-3 text-right whitespace-nowrap">
                  {b.bgaOnly && <span className="block text-[10px] text-[var(--text-tertiary)]">BGA only</span>}
                  {b.waiting === null ? '–' : round1(b.waiting)}
                </td>
                <td className="py-1 pl-3 text-right whitespace-nowrap">{formatHours(b.medianHours)}</td>
                <td className="py-1 pl-3 text-right whitespace-nowrap">{formatHours(b.p90Hours)}</td>
                <td className="py-1 pl-3 text-right whitespace-nowrap">{b.turns}</td>
                <td className="py-1 pl-3 text-right whitespace-nowrap">{b.samples}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
