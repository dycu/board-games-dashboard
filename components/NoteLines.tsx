import { cleanNote } from '@/lib/notes/lines'

// A note as text: its lines side by side, set apart by a thin vertical bar (the same
// as the note banner on game pages), and wrapping where there is no room — not run
// together, and not one under another taking a row each. A note of one line is just
// that text.
export default function NoteLines({ note }: { note: string }) {
  const lines = cleanNote(note).split('\n').filter(Boolean)
  if (lines.length <= 1) return <>{lines[0] ?? ''}</>
  return (
    <>
      {lines.map((line, i) => (
        <span key={`${i}:${line}`}>
          {i > 0 && <span aria-hidden="true" className="inline-block w-px h-3 align-middle bg-[var(--border-default)] mx-2" />}
          {line}
        </span>
      ))}
    </>
  )
}
