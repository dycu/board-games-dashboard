'use client'
import { useEffect, useState } from 'react'
import { PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { ReviewGame, reviewKey } from '@/lib/afterGame'
import { Reaction, REACTIONS, TIER_LABELS, Tier } from '@/lib/ranking/rating'
import { useBacklog } from '@/hooks/useBacklog'
import { useNotes } from '@/hooks/useNotes'
import { useOpponentsContext } from '@/components/OpponentsProvider'
import BacklogListChips from '@/components/BacklogListChips'
import TagEditor from '@/components/TagEditor'

const REACTION_LABEL: Record<Reaction, string> = { '-': 'weak', '+': 'good', '++': 'great' }
const REACTION_SIGN: Record<Reaction, string> = { '-': '−', '+': '+', '++': '++' }

interface Standing { rank: number; score: number; tier?: Tier }
interface ReactionResult { tier?: Tier; before?: Standing; after?: Standing; total: number }

const fmt = (n: number) => n.toFixed(1)

// One panel for everything worth saying about a play that just ended: how it
// felt (nudges the game's position inside its tier), which backlog lists the
// game belongs in, tags for the people at the table, and a note. Lists and tags
// save as they are clicked; the rating and note save with the button.
export default function AfterGamePanel({ game, onClose, onDone }: {
  game: ReviewGame
  onClose: () => void // closed without saving (Skip, Escape, backdrop)
  onDone: () => void // saved
}) {
  const title = game.gameType || game.gameName
  const key = reviewKey(game)
  const backlog = useBacklog()
  const { notes, saveNote } = useNotes()
  const opponents = useOpponentsContext()
  const [reaction, setReaction] = useState<Reaction | null>(null)
  const [saved, setSaved] = useState<Reaction | null>(null)
  const [note, setNote] = useState('')
  const [noteTouched, setNoteTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ReactionResult | null>(null)

  // The rating belongs to the game, not to this play: whatever was said about
  // the game before is what shows here, and saving replaces it
  useEffect(() => {
    let cancelled = false
    fetch('/api/ranking').then(r => r.json()).then(j => {
      const prior = j?.reactions?.[key] as Reaction | undefined
      if (!cancelled && prior && REACTIONS.includes(prior)) { setReaction(prior); setSaved(prior) }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [key])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const existingNote = notes[game.id] ?? ''
  const noteText = noteTouched ? note : existingNote

  const allTags = [...new Set(Object.values(opponents.byPlatform?.[game.platform] ?? {}).flatMap(e => e.tags))].sort()
  const tagsOf = (name: string) => opponents.byPlatform?.[game.platform]?.[name]?.tags ?? []

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      if (reaction !== saved) {
        const res = await fetch('/api/ranking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reaction', ref: key, key, reaction }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error ?? `Server error ${res.status}`)
        setResult(json.result as ReactionResult)
        setSaved(reaction)
      }
      if (noteTouched && noteText.trim() !== existingNote) await saveNote(game.id, noteText)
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
          <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">How was it?</p>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Rating">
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
          <p className="text-xs text-[var(--text-tertiary)]">
            Your rating of the game itself: rating it again after another play replaces it. It moves the game up or down within its tier, never to another one. A game with no tier yet gets its first from this.
          </p>
          {result && (
            <div className="text-xs rounded-md bg-[var(--bg-muted)] px-3 py-2 text-[var(--text-secondary)]" aria-live="polite">
              {result.tier && <>Placed in <b>{TIER_LABELS[result.tier]}</b>. </>}
              {result.before && result.after && (result.before.rank !== result.after.rank || result.before.score !== result.after.score) ? (
                <>Score {fmt(result.before.score)} → <b>{fmt(result.after.score)}</b> · #{result.before.rank} → #{result.after.rank} of {result.total}</>
              ) : result.after ? (
                <>Score <b>{fmt(result.after.score)}</b> · #{result.after.rank} of {result.total}{result.before ? ', unchanged' : ''}</>
              ) : null}
            </div>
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
          <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-col gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">Players</p>
            {game.players.map(name => (
              <div key={name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-medium text-[var(--text-primary)] min-w-[56px]">{name}</span>
                <TagEditor tags={tagsOf(name)} suggestions={allTags} onSave={tags => opponents.saveTags(game.platform, name, tags)} />
              </div>
            ))}
          </div>
        )}

        <div className="px-4 py-3 flex flex-col gap-1.5">
          <label htmlFor="after-game-note" className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">Note</label>
          <input
            id="after-game-note"
            value={noteText}
            onChange={e => { setNote(e.target.value); setNoteTouched(true) }}
            placeholder="optional, e.g. too long with 4 players"
            className="text-sm bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-md px-2.5 py-1.5 text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>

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

// The strip that offers the panel when a game ends; sits with the other
// notices rather than interrupting
export function AfterGameBanner({ game, remaining, onOpen, onDismiss }: {
  game: ReviewGame
  remaining: number
  onOpen: () => void
  onDismiss: () => void
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-default)]">
      <span className="text-xs text-[var(--text-secondary)] min-w-0 truncate">
        ✅ <b className="text-[var(--text-primary)]">{game.gameType || game.gameName}</b> finished{remaining > 1 ? ` · 1 of ${remaining}` : ''}
      </span>
      <button onClick={onOpen} className="ml-auto shrink-0 text-xs font-semibold px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">Rate it</button>
      <button onClick={onDismiss} aria-label="Dismiss" className="shrink-0 text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">✕</button>
    </div>
  )
}
