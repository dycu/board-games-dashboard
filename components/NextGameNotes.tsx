'use client'
import { useNextGameNotes } from '@/hooks/useNextGameNotes'

// What you wrote for the next game of a title (lines marked ➜ in the notes of its
// games), shown where a new game of it is started — a suggestion, a search result,
// the game's history page. "✓ used" takes the line out of the note it was written
// in, so it does not wait there forever.
export default function NextGameNotes({ platform, gameName, className = '' }: { platform: string; gameName: string; className?: string }) {
  const { forTitle, markUsed } = useNextGameNotes()
  const entries = forTitle(platform, gameName)
  if (entries.length === 0) return null

  return (
    <div data-testid="next-game-notes" className={`flex flex-col gap-1 ${className}`}>
      {entries.map(entry => entry.lines.map(line => (
        <div key={`${entry.noteId}:${line.index}`} className="flex items-start gap-2 text-xs rounded border border-dashed border-[var(--accent-border-hover)] bg-[var(--accent-tint)] px-2 py-1">
          <span aria-hidden="true" className="shrink-0 text-[var(--accent)]">➜</span>
          <span className="min-w-0 flex-1 italic text-[var(--text-secondary)] break-words" title={`From your note on ${entry.gameName}`}>
            <span className="not-italic font-medium text-[var(--text-primary)]">For next time: </span>{line.text}
          </span>
          <button
            onClick={() => markUsed(entry, line)}
            aria-label={`Mark used: ${line.text}`}
            title="Used — take it out of the note"
            className="shrink-0 font-medium text-[var(--accent)] hover:underline">
            ✓ used
          </button>
        </div>
      )))}
    </div>
  )
}
