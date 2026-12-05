'use client'
import { useEffect, useRef, useState } from 'react'
import { Game } from '@/lib/types'
import { cleanNote } from '@/lib/notes/lines'
import NoteDialog from './NoteDialog'

// A note can have several lines (Enter in its editor adds one): the banner
// shows them side by side with a thin divider, or stacked on a phone
export function noteLines(note?: string): string[] {
  return (note ?? '').split('\n').map(l => l.trim()).filter(Boolean)
}

// How long the collapsed chip waits before fading itself away if ignored —
// long enough to actually notice it (a glance back at the dashboard right
// after a move), short enough that it doesn't linger as clutter once the
// moment's passed.
const AUTO_DISMISS_MS = 20_000

// shownAt is when the fetch that confirmed the move STARTED, but the chip only appears
// once that fetch has finished, and can be seen later still (the tab was in the
// background, a platform was slow). Counting the 20 seconds from shownAt used them up
// before the chip was on screen, so it showed up expired and vanished at once. The
// clock now starts when the chip first appears; only a move confirmed longer ago than
// STALE_AFTER_MS is treated as a leftover that goes straight away. The start is
// remembered, so a same-tab navigation and back (BGA) does not restart it.
const STALE_AFTER_MS = 30 * 60_000
export function noteClockStart(gameId: string, shownAt: number, now = Date.now()): number {
  const key = `note-prompt-clock:${gameId}:${shownAt}`
  try {
    const stored = Number(localStorage.getItem(key))
    if (stored > 0) return stored
    const start = now - shownAt <= STALE_AFTER_MS ? now : shownAt
    localStorage.setItem(key, String(start))
    return start
  } catch {
    return now - shownAt <= STALE_AFTER_MS ? now : shownAt
  }
}

// Shown once a fetch made while actually back on the dashboard confirms a
// move landed (see lib/dismissal.ts's nextNotePrompt) — the moment the plan
// for next round is still fresh, and the one moment that's reliably true
// regardless of whether the game opened in this tab or a new one.
//
// Not a full-screen blocking dialog: most of the time there's nothing to
// actually write, and forcing a decision every single time — even a
// one-click dismissal — trained a "make it go away" reflex rather than an
// actual pause to think, and was the whole reason this existed. But not a
// corner toast either, unlike the rest of the dashboard's ambient notices
// (NotificationTray) — this is the one notice that actually asks for a
// decision (even "nothing to add" is one), where the others are pure FYI,
// and a decision point that's easy to miss defeats its own purpose. That's
// the standard toast/snackbar (passive, transient, corner) vs. banner
// (needs a decision, stays until it gets one, full-width/top) split —
// collapsed, this renders as a full-width banner, looking the part, but
// still a fixed overlay rather than something in normal document flow: an
// in-flow version (pushing TopNav/the grid down) briefly replaced this,
// and it could appear mid-click — e.g. arriving right as a refresh landed
// while you were reaching for a game card — shifting the whole grid under
// the pointer and landing the click on whatever else was now there.
// Floating over the page instead can only ever misdirect a click meant for
// the strip it actually covers (the top of the page), not anything below
// it. Tapping it expands to the same note field as before, now with no
// auto-dismiss once expanded, so actually writing something never races
// the clock.
export default function NotePromptPopup({ game, note, shownAt, onSave }: {
  game: Game
  note?: string
  // When this prompt actually became due (Unix ms) — lib/dismissal.ts's
  // movedSeenAt, already persisted to localStorage for exactly this reason.
  // The auto-dismiss clock is computed from this, not just "20s after this
  // component happened to mount": a plain in-component timer either gets
  // throttled for minutes while the tab sits backgrounded (a game opened in
  // a new tab), or is wiped out and restarted from zero by a same-tab
  // navigation and back (BGA) — both left a long-stale chip waiting
  // indefinitely for a tick that was never coming.
  shownAt?: number
  // Saving empty text deletes the note (useNotes) — that's how Delete works
  onSave: (text: string) => void
}) {
  const lines = noteLines(note)
  const [expanded, setExpanded] = useState(false)

  // The collapsed banner floats (fixed) rather than pushing the page down —
  // see the comment above on why — which means it needs its own top offset
  // to avoid simply covering TopNav outright instead: measured from TopNav
  // itself (its height isn't a constant — it wraps to a second row on a
  // narrow phone) rather than threaded down as a prop, since TopNav is
  // GameGrid's, not this component's or app/page.tsx's own, to pass along.
  const [topOffset, setTopOffset] = useState(0)
  useEffect(() => {
    if (expanded) return
    const nav = document.getElementById('app-top-nav')
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing to TopNav's own rendered height, an external DOM read with nothing else to derive it from
    setTopOffset(nav?.getBoundingClientRect().height ?? 0)
    if (!nav) return
    const observer = new ResizeObserver(() => setTopOffset(nav.getBoundingClientRect().height))
    observer.observe(nav)
    return () => observer.disconnect()
  }, [expanded])

  // Resets to collapsed whenever the prompt switches to a different game,
  // and fills in the note if it's still loading (useNotes) when the popup
  // first opens. Done while rendering (React's "adjust state when a prop
  // changes" pattern) rather than in an effect.
  const resetKey = `${game.id}\u0000${note ?? ''}`
  const [lastResetKey, setLastResetKey] = useState(resetKey)
  if (resetKey !== lastResetKey) {
    setLastResetKey(resetKey)
    setExpanded(false)
  }
  // Dismissing the collapsed chip (its ✕, a click on it, or it simply timing
  // out) saves the note unchanged — the point isn't the save itself, it's that
  // this is what marks the prompt handled (see dismissNotePrompt in
  // app/page.tsx), so it doesn't show again for this same move. The editor
  // itself is NoteDialog, the same window as everywhere else a note is edited.
  const save = () => onSave(cleanNote(note ?? ''))
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })

  // On desktop, expanding shouldn't require reaching for the mouse: Enter
  // opens the chip from wherever focus happens to be, the same as clicking
  // it, as long as that isn't itself a field being typed into (a filter
  // box elsewhere on the page, say) — that keypress belongs to whatever's
  // actually focused, not to this chip sitting quietly in the corner.
  useEffect(() => {
    if (expanded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      // Without this, the same Enter press's own default action (insert a
      // newline) lands in the textarea anyway: moving focus into it mid-
      // keydown, below, makes the browser apply that default action to
      // wherever focus ends up, not to whatever was focused when the key
      // was actually pressed.
      e.preventDefault()
      setExpanded(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  // The collapsed chip fades on its own if ignored, timed from `shownAt`
  // rather than "now" — see that prop's own comment. Re-checked (and its
  // timer re-armed for whatever's actually left) the moment the tab regains
  // visibility or focus, not just on whatever cadence an unthrottled
  // setTimeout would otherwise tick at, so a chip left waiting through a
  // backgrounded tab resolves the instant the user is back rather than
  // whenever the browser next deigns to run it.
  useEffect(() => {
    if (expanded || shownAt === undefined) return
    const clockStart = noteClockStart(game.id, shownAt)
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (timer) clearTimeout(timer)
      const remaining = clockStart + AUTO_DISMISS_MS - Date.now()
      if (remaining <= 0) { saveRef.current(); return }
      timer = setTimeout(check, remaining)
    }
    check()
    const onVisible = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [expanded, shownAt, game.id])

  // Delete removes the note and closes — saving empty text is what deletes it,
  // and saving is also what marks the prompt handled
  const remove = () => { onSave(''); setExpanded(false) }

  if (!expanded) {
    return (
      <div
        style={{ top: topOffset }}
        // z-[35]: above the Active page's sticky toolbar (z-30, which sits right where this
        // banner is and, being later in the page, hid it at the same level) and the cards
        // (their buttons are z-10), but below the game detail panel (z-40), which an
        // earlier z-50 used to cover the top of
        className="fixed left-0 right-0 z-[35] bg-[var(--accent-tint)] border-b border-[var(--accent-border-hover)] shadow-sm"
      >
        <div className="flex items-start gap-3 px-3 sm:px-5 py-2">
          <button
            onClick={save}
            title="Dismiss"
            // Explicit aria-label: the visible content below is the note
            // itself once there is one, which would otherwise become the
            // accessible name in its place — a stable one matters more here
            // than usual, since this banner's whole point is to be found
            // again by its game, with or without an existing note.
            aria-label={`Note for ${game.gameName} — dismiss`}
            className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-left text-sm">
            {/* An existing note shown in full here (wrapping, not truncated
                — a long one should still be fully readable), not just "Note
                for X?" — the point is to let the current plan be judged
                still fine at a glance, without having to expand just to
                check. Several lines are set apart by a thin divider (side by
                side), or stacked with a bar at their left on a phone. */}
            <span className="font-medium text-[var(--text-primary)]">
              📝 {note ? game.gameName : `Note for ${game.gameName}?`}
            </span>
            {lines.length > 1 ? (
              <span className="flex flex-col sm:flex-row sm:flex-wrap sm:items-baseline gap-y-1 sm:gap-x-2 min-w-0">
                {lines.map((line, i) => (
                  <span key={`${i}:${line}`} className="flex items-baseline gap-x-2 min-w-0">
                    {i > 0 && <span aria-hidden="true" className="hidden sm:inline-block self-center w-px h-3.5 bg-[var(--accent-border-hover)]" />}
                    <span className="italic text-[var(--text-secondary)] break-words border-l-2 border-[var(--accent-border-hover)] pl-2 sm:border-l-0 sm:pl-0">{line}</span>
                  </span>
                ))}
              </span>
            ) : (
              note && <span className="italic text-[var(--text-secondary)] break-words">{note}</span>
            )}
          </button>
          {/* The same buttons as the note banner on game pages (userscript):
              Edit ›, the bin, ✕ — except that ✕ (and the banner itself) dismisses
              it for good rather than collapsing it to a tab. */}
          <button
            onClick={() => setExpanded(true)}
            aria-label={note ? `Edit the note on ${game.gameName}` : `Add a note to ${game.gameName}`}
            className="shrink-0 text-xs font-medium text-[var(--accent)] hover:underline py-1">
            {note ? 'Edit ›' : 'Add a note ›'}
          </button>
          {note && (
            <button
              onClick={remove}
              aria-label={`Delete the note on ${game.gameName}`}
              title="Delete note"
              className="shrink-0 p-1 text-[var(--icon-muted)] hover:text-red-500">
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h2v-8h-2zm4 0v8h2v-8h-2z" /></svg>
            </button>
          )}
          <button
            onClick={save}
            aria-label="Dismiss note prompt"
            title="Dismiss"
            className="shrink-0 text-[var(--icon-muted)] hover:text-[var(--text-primary)] text-sm leading-none p-1">
            ✕
          </button>
        </div>
      </div>
    )
  }

  return (
    <NoteDialog
      title={game.gameName}
      note={note}
      onSave={onSave}
      onDelete={note ? remove : undefined}
      onClose={() => setExpanded(false)}
    />
  )
}
