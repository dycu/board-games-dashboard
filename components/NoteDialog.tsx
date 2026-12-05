'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MARKER_LABELS, cleanNote, dropIndex, dropTarget, moveLine, nextMarker, splitMarker, withMarker } from '@/lib/notes/lines'

const NOTE_MAX_LENGTH = 300 // same limit as the server (lib/notes/store.ts)

// The note editor — one window, wherever a note is edited: the banner after a
// move, a card's or row's ✎, the detail panel. The same as the editor in the
// game-page note banner (game-notes-banner userscript): the note's lines, one
// row each — a handle to drag it by (or Alt+↑/↓) to set the order, a circle to
// tap through the markers 🎯 ⚠️ ➜, the text, its own ✕ — and Save, Delete,
// + Line, Clear.
//
// Enter adds a line; Ctrl/Cmd+Enter, the Save button, Escape and clicking outside
// all save (onSave gets the cleaned text); the ✕ in the corner closes without
// saving; Delete removes the note. The caller closes it after any of them.
// Centered under the top of the screen, not left-aligned or at the bottom: an
// on-screen keyboard (phone, and especially a tablet in landscape) eats the
// bottom of the viewport, which would sit right behind the very field it covers.
export default function NoteDialog({ title, note, onSave, onDelete, onClose }: {
  title: string // the game's name
  note?: string
  onSave: (text: string) => void
  onDelete?: () => void
  onClose: () => void // without saving
}) {
  const [draft, setDraft] = useState(note ?? '')
  const rowRefs = useRef<(HTMLInputElement | null)[]>([])
  const wrapRefs = useRef<(HTMLDivElement | null)[]>([])
  // A line being dragged to a new place: where it was, and where it would drop
  const [drag, setDrag] = useState<{ from: number; drop: number } | null>(null)
  // Where the cursor goes once the rows have re-rendered (after Enter, Backspace, …)
  const pendingFocus = useRef<{ index: number; pos?: number } | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  const save = () => onSave(cleanNote(draft))
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })

  // Plain .focus() alone leaves the cursor at the very start of an existing
  // note (a browser default), so typing right away inserts before it instead of
  // continuing it — easy to miss with a mouse but not with a keyboard-only flow
  useEffect(() => {
    const els = rowRefs.current.filter(Boolean) as HTMLInputElement[]
    const el = els[els.length - 1]
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  // Puts the cursor where the last row edit asked for, once the rows are drawn
  useEffect(() => {
    const p = pendingFocus.current
    if (!p) return
    pendingFocus.current = null
    const el = rowRefs.current[p.index]
    if (!el) return
    el.focus()
    const pos = p.pos ?? el.value.length
    el.setSelectionRange(pos, pos)
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') saveRef.current() }
    // Marks Escape as taken before anything else sees it, so a panel behind this
    // window (the game's detail panel) does not close along with it
    const claimEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') e.preventDefault() }
    const onPointerDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) saveRef.current()
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('keydown', claimEscape, true)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('keydown', claimEscape, true)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [])

  // Clear only empties the field, saving nothing, and keeps the cursor in it (see
  // its onMouseDown) so a fresh plan can be typed right away without the on-screen
  // keyboard closing and reopening.
  const clear = () => { setDraft(''); pendingFocus.current = { index: 0 } }

  // The editor is a list of lines (rows), each with its own ✕ — removing a line
  // is only offered while editing. The draft stays one string, lines joined by
  // \n; empty rows are kept while editing and dropped on save.
  const rows = draft.split('\n')
  const setRows = (next: string[]) => {
    let joined = next.join('\n')
    if (joined.length > NOTE_MAX_LENGTH) joined = joined.slice(0, NOTE_MAX_LENGTH)
    setDraft(joined)
  }
  // A line's marker (🎯 ⚠️ ➜) is the emoji at its start; the field shows only the text
  const editRow = (i: number, value: string) =>
    setRows(rows.map((r, j) => (j === i ? withMarker(value.replace(/\n/g, ' '), splitMarker(r).marker) : r)))
  const cycleMarker = (i: number) => {
    const { marker, text } = splitMarker(rows[i])
    setRows(rows.map((r, j) => (j === i ? withMarker(text, nextMarker(marker)) : r)))
    pendingFocus.current = { index: i }
  }
  const removeRow = (i: number) => {
    const next = rows.filter((_, j) => j !== i)
    setRows(next.length ? next : [''])
    pendingFocus.current = { index: Math.max(0, i - 1) }
  }
  const addRowAfter = (i: number, split?: number) => {
    const next = [...rows]
    const { marker, text } = splitMarker(next[i] ?? '')
    next[i] = split === undefined ? next[i] ?? '' : withMarker(text.slice(0, split), marker)
    next.splice(i + 1, 0, split === undefined ? '' : text.slice(split))
    setRows(next)
    pendingFocus.current = { index: i + 1, pos: 0 }
  }
  // Moving a line (dragging its handle, or Alt+↑/↓ in it) is how the order — the
  // main goal at the top — is set
  const moveRow = (from: number, to: number, pos?: number) => {
    if (from === to) return
    setRows(moveLine(rows, from, to))
    pendingFocus.current = { index: to, pos }
  }
  const dragMove = (i: number, clientY: number) => {
    const middles = rows.map((_, j) => {
      const r = wrapRefs.current[j]?.getBoundingClientRect()
      return r ? r.top + r.height / 2 : 0
    })
    setDrag({ from: i, drop: dropIndex(middles, clientY) })
  }
  const dragEnd = () => {
    if (drag) moveRow(drag.from, dropTarget(drag.from, drag.drop))
    setDrag(null)
  }
  // The drop would leave the line where it is: no line shown
  const dropsHere = (before: number) => !!drag && drag.drop === before && dropTarget(drag.from, drag.drop) !== drag.from

  const dialog = (
    <div className="fixed top-0 left-0 right-0 z-50 flex justify-center px-3 pt-3">
      <div
        ref={panelRef}
        role="dialog"
        aria-labelledby={titleId}
        className="w-full max-w-sm bg-[var(--bg-surface)] rounded-lg shadow-xl border border-[var(--border-default)] p-4"
      >
        <div className="flex items-start gap-2 mb-3">
          <h2 id={titleId} className="flex-1 text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
          {/* Closes without saving — the one way out that does not save */}
          <button
            onClick={onClose}
            aria-label="Close without saving"
            title="Close without saving"
            className="shrink-0 text-sm leading-none p-0.5 text-[var(--icon-muted)] hover:text-[var(--text-primary)]">
            ✕
          </button>
        </div>
        <div className="mb-3 flex flex-col gap-1.5">
          {rows.map((row, i) => {
            const { marker, text } = splitMarker(row)
            return (
            <div
              key={i}
              ref={el => { wrapRefs.current[i] = el }}
              className={`flex items-center gap-1 rounded
                ${drag?.from === i ? 'opacity-40' : ''}
                ${dropsHere(i) ? 'border-t-2 border-[var(--accent)]' : 'border-t-2 border-transparent'}
                ${i === rows.length - 1 && dropsHere(rows.length) ? 'border-b-2 border-b-[var(--accent)]' : ''}`}>
              {rows.length > 1 && (
                // Drag to reorder: pointer events on the handle only, so a phone
                // can still scroll the page by touching anywhere else
                <button
                  type="button"
                  aria-label={`Drag line ${i + 1} to move it`}
                  title="Drag to move this line (Alt+↑/↓ in it)"
                  onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag({ from: i, drop: i }) }}
                  onPointerMove={e => { if (drag?.from === i) dragMove(i, e.clientY) }}
                  onPointerUp={dragEnd}
                  onPointerCancel={() => setDrag(null)}
                  className="shrink-0 cursor-grab touch-none select-none px-1 py-1.5 text-sm leading-none text-[var(--icon-muted)] hover:text-[var(--text-primary)]">
                  ⋮⋮
                </button>
              )}
              <button
                type="button"
                onClick={() => cycleMarker(i)}
                onMouseDown={e => e.preventDefault()}
                aria-label={`Mark line ${i + 1}: ${marker ? MARKER_LABELS[marker] : 'none'}`}
                title="Mark it: goal, watch out, for the next game"
                className={`shrink-0 w-6 h-7 text-sm leading-none rounded ${marker ? '' : 'text-[var(--icon-muted)] hover:text-[var(--text-primary)]'}`}>
                {marker ?? '○'}
              </button>
              <input
                ref={el => { rowRefs.current[i] = el }}
                value={text}
                onChange={e => editRow(i, e.target.value)}
                // Enter adds a line (splitting this one at the cursor);
                // Ctrl/Cmd+Enter, Save, Escape or clicking outside save;
                // Backspace in an empty line clears its marker, then removes it;
                // Alt+↑/↓ moves it
                onKeyDown={e => {
                  const input = e.currentTarget
                  if (e.altKey && e.key === 'ArrowUp' && i > 0) {
                    e.preventDefault()
                    moveRow(i, i - 1, input.selectionStart ?? undefined)
                  } else if (e.altKey && e.key === 'ArrowDown' && i < rows.length - 1) {
                    e.preventDefault()
                    moveRow(i, i + 1, input.selectionStart ?? undefined)
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    if (e.ctrlKey || e.metaKey) save()
                    else addRowAfter(i, input.selectionStart ?? text.length)
                  } else if (e.key === 'Backspace' && text === '' && marker) {
                    e.preventDefault()
                    setRows(rows.map((r, j) => (j === i ? '' : r)))
                  } else if (e.key === 'Backspace' && text === '' && rows.length > 1) {
                    e.preventDefault()
                    removeRow(i)
                  } else if (e.key === 'ArrowUp' && i > 0) {
                    e.preventDefault()
                    rowRefs.current[i - 1]?.focus()
                  } else if (e.key === 'ArrowDown' && i < rows.length - 1) {
                    e.preventDefault()
                    rowRefs.current[i + 1]?.focus()
                  }
                }}
                onPaste={e => {
                  const pasted = e.clipboardData.getData('text')
                  if (!pasted.includes('\n')) return
                  e.preventDefault()
                  const lines = pasted.split(/\r?\n/)
                  const at = e.currentTarget.selectionStart ?? text.length
                  const end = e.currentTarget.selectionEnd ?? at
                  const next = [...rows]
                  const merged = [withMarker(text.slice(0, at) + lines[0], marker), ...lines.slice(1)]
                  merged[merged.length - 1] += text.slice(end)
                  next.splice(i, 1, ...merged)
                  setRows(next)
                  pendingFocus.current = { index: i + merged.length - 1 }
                }}
                placeholder={i === 0 ? 'Note for this game…' : 'Next line…'}
                aria-label={i === 0 ? `Note for ${title}` : `Note for ${title}, line ${i + 1}`}
                className="flex-1 min-w-0 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)] px-2.5 py-1.5 rounded border border-[var(--accent)]"
              />
              {rows.length > 1 && (
                <button
                  onClick={() => removeRow(i)}
                  onMouseDown={e => e.preventDefault()}
                  aria-label={`Remove line ${i + 1}`}
                  title="Remove this line"
                  className="shrink-0 text-sm leading-none px-2 py-1.5 rounded text-[var(--icon-muted)] hover:text-red-500">
                  ✕
                </button>
              )}
            </div>
            )
          })}
        </div>
        <div className="flex items-center gap-3">
          {onDelete && (
            <button
              onClick={onDelete}
              aria-label={`Delete the note on ${title}`}
              title="Delete the note and close"
              className="text-xs text-[var(--text-tertiary)] hover:text-red-500">
              Delete
            </button>
          )}
          <button
            onClick={() => addRowAfter(rows.length - 1)}
            onMouseDown={e => e.preventDefault()}
            title="Add another line to the note"
            className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
            + Line
          </button>
          {draft && (
            <button
              onClick={clear}
              onMouseDown={e => e.preventDefault()}
              title="Empty the field to write a new note (nothing is saved yet)"
              className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
              Clear
            </button>
          )}
          <button onClick={save} className="ml-auto text-xs font-medium px-3 py-1.5 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">
            Save
          </button>
        </div>
      </div>
    </div>
  )
  return typeof document === 'undefined' ? null : createPortal(dialog, document.body)
}
