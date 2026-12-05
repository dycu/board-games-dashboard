// The lines of a note and what the editor does with them. A note is plain text,
// one line per row; a marker is just an emoji at the start of a line, so nothing
// that reads a note needs to know about it. The note-banner userscript keeps the
// same rules in its own copy (it cannot import this).

export const MARKERS = ['🎯', '⚠️', '➜'] as const
export const MARKER_LABELS: Record<string, string> = { '🎯': 'goal', '⚠️': 'watch out', '➜': 'next game' }

// A line's marker and the text after it
export function splitMarker(line: string): { marker: string | null; text: string } {
  for (const marker of MARKERS) {
    if (line.startsWith(marker)) return { marker, text: line.slice(marker.length).replace(/^\s+/, '') }
  }
  return { marker: null, text: line }
}

export function withMarker(text: string, marker: string | null): string {
  return marker ? `${marker} ${text}` : text
}

// none → 🎯 → ⚠️ → ➜ → none: one tap per step, nothing to pick from. ➜ is for
// the next game of the same title: it is shown wherever such a game is started
// (lib/notes/nextGame.ts)
export function nextMarker(current: string | null): string | null {
  if (current === null) return MARKERS[0]
  const i = MARKERS.indexOf(current as (typeof MARKERS)[number])
  return i < 0 || i === MARKERS.length - 1 ? null : MARKERS[i + 1]
}

// A row moved to the index it should end up at
export function moveLine<T>(rows: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= rows.length || to < 0 || to >= rows.length) return rows
  const next = [...rows]
  const [row] = next.splice(from, 1)
  next.splice(to, 0, row)
  return next
}

// Where a dragged row would drop: the number of rows whose middle is above the
// pointer (0 = before the first, rows.length = after the last)
export function dropIndex(middles: number[], y: number): number {
  return middles.filter(m => m < y).length
}

// The index a row dragged from `from` ends up at when dropped at `drop`
export function dropTarget(from: number, drop: number): number {
  return drop > from ? drop - 1 : drop
}

// The note as it is saved: lines trimmed, empty ones and ones holding only a marker dropped
export function cleanNote(draft: string): string {
  return draft.split('\n').map(l => l.trim()).filter(l => l && splitMarker(l).text !== '').join('\n')
}

// The lines marked ➜ ("for the next game"), as the text after the marker, with
// their place among the saved lines (so one can be taken out again)
export interface NextGameLine { index: number; text: string }

export function nextGameLines(note: string): NextGameLine[] {
  return cleanNote(note).split('\n').flatMap((line, index) => {
    const { marker, text } = splitMarker(line)
    return marker === '➜' && text ? [{ index, text }] : []
  })
}

// The note without one of its ➜ lines. Found by place, or by text if the note
// changed since it was read; untouched when the line is no longer there.
export function withoutNextGameLine(note: string, line: NextGameLine): string {
  const lines = cleanNote(note).split('\n')
  const is = (l: string | undefined) => l !== undefined && splitMarker(l).marker === '➜' && splitMarker(l).text === line.text
  const at = is(lines[line.index]) ? line.index : lines.findIndex(is)
  if (at < 0) return note
  return lines.filter((_, i) => i !== at).join('\n')
}
