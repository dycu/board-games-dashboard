'use client'
import { useRef, useState } from 'react'
import { Game, Tournament, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BacklogList, SHORT_LIST_LABELS } from '@/lib/backlog/list'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { formatTimeRemaining } from '@/lib/connectors/utils'
import { deadlineSoon } from '@/lib/sort-filter'
import HistoryLink from './HistoryLink'
import HoldTooltip from './HoldTooltip'
import PlayerHoverCard from './PlayerHoverCard'
import ProgressBar from './ProgressBar'
import TableMovesPopup from './TableMovesPopup'
import VariantTag from './VariantTag'

// Pin (always first in its section) and sink (always last) are opposite
// ends of one priority scale, not two independent flags — null is neither.
export type Priority = 'pinned' | 'sunk' | null

export interface GameItemProps {
  game: Game
  priority: Priority
  onCyclePriority: (id: string) => void
  onOpen: () => void // the dashboard dims an opened game until the next refresh
  onShowDetails?: (id: string) => void // opens the game's detail panel (clicking its name)
  opponentSlowDays: number
  deadlineSoonHours: number
  note?: string
  onSaveNote?: (id: string, text: string) => void
  // A short persistent label for the game — e.g. to tell apart several
  // simultaneous games of the same title when GMing. Separate from `note`,
  // which is for round-to-round planning and gets cleared often; a table
  // label needs to survive that.
  tableLabel?: string
  onSaveTableLabel?: (id: string, text: string) => void
  now: number
  opened?: boolean // opened since the last refresh that saw me back: dimmed until then
  backlogLists: BacklogList[] // the backlog list(s) this title is tracked under, if any — see BacklogBadge
  gameTags: string[] // this title's own tags (e.g. "live"), set from the History game page — see GameTagBadge
  // Set when this table is the live match for one of the player's tracked
  // tournaments (cross-referenced client-side in GameGrid by table id — see
  // TournamentBadge) — not every platform exposes tournaments, so most games
  // never have one.
  tournament?: Tournament
}

const BADGE_FALLBACK = 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'

export function openTarget(game: Game): string {
  // BGA opens in this tab (desktop mode on tablets); other sites in a new one
  return game.platform === 'bga' ? '_self' : '_blank'
}

export function isOpponentSlow(game: Game, opponentSlowDays: number, now: number): boolean {
  return !game.myTurn && now - game.lastMoveAt.getTime() > opponentSlowDays * 86_400_000
}

// The whole card/row is the link: an invisible layer over it, with the
// buttons raised above it so they stay clickable
// (Opening used to stop first on a popup showing the game's note — removed
// in favour of the note banner the game-notes-banner userscript shows on the
// game page itself; last version with the popup: tag v1.106.0-read-note-popup.)
function CoverLink({ game, onOpen }: { game: Game; onOpen: () => void }) {
  return (
    <a
      href={game.gameUrl}
      target={openTarget(game)}
      rel="noopener noreferrer"
      aria-label={`Open ${game.gameName}`}
      onClick={onOpen}
      onAuxClick={onOpen}
      onContextMenu={onOpen}
      className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    />
  )
}

// Cycles neutral -> pinned -> sunk -> neutral. One control instead of two
// independent buttons, so a game can't end up both pinned and sunk at
// once — a real contradiction (always-first and always-last) the old
// pair of buttons allowed.
export function PriorityButton({ game, priority, onCyclePriority }: Pick<GameItemProps, 'game' | 'priority' | 'onCyclePriority'>) {
  const label = priority === 'pinned' ? 'Pinned to the top — click to sink to the end instead'
    : priority === 'sunk' ? 'Sunk to the end — click to clear'
    : 'Pin to the top'
  const glyph = priority === 'pinned' ? '★' : priority === 'sunk' ? '▼' : '☆'
  const color = priority === 'pinned' ? 'text-amber-400'
    : priority === 'sunk' ? 'text-slate-400'
    : 'text-[var(--icon-muted)] hover:text-amber-400'
  return (
    <button
      aria-label={label}
      title={label}
      onClick={() => onCyclePriority(game.id)}
      className={`relative z-10 text-sm transition-colors ${color}`}>
      {glyph}
    </button>
  )
}

// The game's name. With a details handler it is a button above the card's cover
// link, so clicking it opens the detail panel while the rest of the card still
// opens the game itself, as before.
function GameName({ game, onShowDetails, className = '' }: { game: Game; onShowDetails?: (id: string) => void; className?: string }) {
  const base = `min-w-0 truncate text-[var(--text-primary)] ${className}`
  if (!onShowDetails) return <span className={base}>{game.gameName}</span>
  return (
    <button
      type="button"
      onClick={() => onShowDetails(game.id)}
      title="Show details"
      aria-label={`Details of ${game.gameName}`}
      className={`relative z-10 text-left cursor-pointer underline-offset-2 decoration-[var(--accent-border-hover)] hover:text-[var(--accent)] hover:underline ${base}`}
    >
      {game.gameName}
    </button>
  )
}

export function Badge({ game, small }: { game: Game; small?: boolean }) {
  return (
    <span title={PLATFORM_LABELS[game.platform]} className={`shrink-0 font-bold uppercase tracking-wide rounded-full ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'} ${BADGE_COLORS[game.platform] ?? BADGE_FALLBACK}`}>
      {PLATFORM_SHORT_LABELS[game.platform]}
    </span>
  )
}

// A comma-joined list of player names, each hoverable/tappable (see
// PlayerHoverCard) and clickable through to their Players page entry.
// `highlight` (the resolved currentPlayer, if any) picks one name out to
// bold — used by GameRow's "waiting for" line so it shows the whole
// table, not just whoever's turn it is.
export function PlayerNames({ platform, names, avatars, highlight }: {
  platform: Game['platform']; names: string[]; avatars?: Record<string, string>; highlight?: string
}) {
  return (
    <>
      {names.map((name, i) => (
        <span key={name}>
          {i > 0 && ', '}
          <PlayerHoverCard platform={platform} name={name} avatarUrl={avatars?.[name]} highlighted={highlight !== undefined && name === highlight} />
        </span>
      ))}
    </>
  )
}

const DOT_GROUP_SIZE = 5

// Today's moves on this game, one dot each — grouped in fives (a glance
// reads "two full rows and three" instead of counting dots one by one),
// and never capped: a very active day just grows another row rather than
// losing moves to a "+N" overflow. Whichever dots are new since the last
// render pop in (see .dot-pop in globals.css) — the point is to feel the
// count move, not just read a bigger number.
// This button is the only entry point into TableMovesPopup (a table's full
// move history, not just today), so it still renders — as a single muted
// dot, not the orange cluster — on a day with nothing to show yet, rather
// than leaving no way at all to check past days' history until today has
// its own move.
function MoveCountBadge({ game, small }: { game: Game; small?: boolean }) {
  const count = game.moveCountToday ?? 0
  // The previous render's count, to tell which dots are new — React's own
  // "adjust state during render" pattern (not a ref: reading one during
  // render isn't allowed) for deriving a previous value from a prop change.
  const [trackedCount, setTrackedCount] = useState(count)
  const [prevCount, setPrevCount] = useState(0)
  if (count !== trackedCount) {
    setPrevCount(trackedCount)
    setTrackedCount(count)
  }
  // Anchors itself to this button (btnRef), the same way ProgressBar's own
  // tooltip anchors to the progress bar, rather than a page-centered dialog.
  const [historyOpen, setHistoryOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const dotSize = small ? 'w-1.5 h-1.5' : 'w-2 h-2'
  const groups = Math.ceil(count / DOT_GROUP_SIZE)

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setHistoryOpen(true)}
        aria-label={`Move history for ${game.gameName}`}
        title={count ? `${count} move${count === 1 ? '' : 's'} today` : 'Move history'}
        className="relative z-10 inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 -m-1.5 p-1.5 rounded hover:bg-[var(--bg-muted)]">
        {count === 0 ? (
          <span className={`inline-block rounded-full ${dotSize} bg-[var(--border-default)]`} />
        ) : Array.from({ length: groups }, (_, gi) => {
          const start = gi * DOT_GROUP_SIZE
          const inGroup = Math.min(DOT_GROUP_SIZE, count - start)
          return (
            <span key={gi} className="inline-flex gap-0.5">
              {Array.from({ length: inGroup }, (_, i) => {
                const idx = start + i
                return (
                  <span
                    key={idx}
                    className={`inline-block rounded-full ${dotSize} ${gi % 2 === 0 ? 'bg-orange-500' : 'bg-orange-300'} ${idx >= prevCount ? 'dot-pop' : ''}`}
                  />
                )
              })}
            </span>
          )
        })}
      </button>
      {historyOpen && <TableMovesPopup game={game} anchorRef={btnRef} onClose={() => setHistoryOpen(false)} />}
    </>
  )
}

// Only shown when this title is actually tracked somewhere in the backlog
// — an untracked game's card looks exactly like it did before this
// existed. Muted on purpose: this is a cross-reference, not a status that
// needs attention the way the heat or deadline badges do.
// Collapsed to "+N" past the first once a title is on more than one backlog
// list — see GameTagBadge's own comment on why the rest is revealed via
// HoldTooltip (hover/tap) rather than a plain title attribute.
export function BacklogBadge({ lists, small, all }: { lists: BacklogList[]; small?: boolean; all?: boolean }) {
  if (lists.length === 0) return null
  const labels = lists.map(l => SHORT_LIST_LABELS[l])
  // `all`: where there is room (the detail panel), every list is its own badge
  if (all) {
    return (
      <>
        {labels.map(l => (
          <span key={l} className={`shrink-0 font-medium rounded-full bg-[var(--bg-muted)] text-[var(--text-secondary)] ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'}`}>🔖 {l}</span>
        ))}
      </>
    )
  }
  const text = labels.length === 1 ? labels[0] : `${labels[0]} +${labels.length - 1}`
  const badge = (
    <span className={`shrink-0 font-medium rounded-full bg-[var(--bg-muted)] text-[var(--text-secondary)] ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'}`}>
      🔖 {text}
    </span>
  )
  if (labels.length === 1) return badge
  return (
    <HoldTooltip ariaLabel={`In your backlog: ${labels.join(', ')}`} tooltip={labels.join(', ')}>
      {badge}
    </HoldTooltip>
  )
}

// A title's own tags (e.g. "live") — set only from the History game page
// (see its own TagEditor), shown here and everywhere else the title turns
// up so they're actually useful to spot at a glance, not just searchable.
// Collapsed to "+N" past the first once there's more than one — a plain
// `title` attribute doesn't show on touch and (unlike HoldTooltip) can't
// list the rest in a way a screen reader reads out, so hovering or tapping
// the badge instead reveals the full list.
export function GameTagBadge({ tags, small, all }: { tags: string[]; small?: boolean; all?: boolean }) {
  if (tags.length === 0) return null
  // `all`: where there is room (the detail panel), every tag is its own badge —
  // no hover needed, which also can't show above a panel scrolled to its top
  if (all) {
    return (
      <>
        {tags.map(t => (
          <span key={t} className={`shrink-0 whitespace-nowrap font-medium rounded-full bg-[var(--accent-tint)] text-[var(--accent)] ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'}`}>🏷 {t}</span>
        ))}
      </>
    )
  }
  const text = tags.length === 1 ? tags[0] : `${tags[0]} +${tags.length - 1}`
  const badge = (
    <span className={`shrink-0 whitespace-nowrap font-medium rounded-full bg-[var(--accent-tint)] text-[var(--accent)] ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'}`}>
      🏷 {text}
    </span>
  )
  if (tags.length === 1) return badge
  return (
    <HoldTooltip ariaLabel={`Tagged: ${tags.join(', ')}`} tooltip={tags.join(', ')}>
      {badge}
    </HoldTooltip>
  )
}

// Only shown on a table that's a live match in one of the player's tracked
// tournaments — links through to our own Tournaments tab (the specific
// tournament's card, via its #id anchor) rather than the platform's own
// tournament page, so a click stays inside the dashboard.
export function TournamentBadge({ tournament, small }: { tournament: Tournament; small?: boolean }) {
  return (
    <a
      href={`/tournaments#${tournament.id}`}
      title={`Tournament: ${tournament.name}`}
      className={`relative z-10 shrink-0 font-medium rounded-full bg-amber-100 text-amber-700 hover:bg-amber-200 ${small ? 'text-[10px] px-1.5 py-px' : 'text-[11px] px-2 py-0.5'}`}>
      🏆 {small ? 'Tourney' : tournament.name}
    </a>
  )
}

export function NoteEditor({ game, note, onSaveNote, compact }: Pick<GameItemProps, 'game' | 'note' | 'onSaveNote'> & { compact?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  if (!onSaveNote) return note ? <p className="text-xs text-[var(--text-secondary)] italic whitespace-pre-line break-words">{note}</p> : null

  if (editing) {
    const save = () => { onSaveNote(game.id, draft); setEditing(false) }
    return (
      // A textarea, not an input: a note can have several lines (Enter),
      // which a single-line input would flatten. Enter adds a line.
      <textarea
        autoFocus
        rows={1}
        value={draft}
        maxLength={300}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          // Enter adds a line (a note can have several); Ctrl/Cmd+Enter or leaving the field saves
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save() }
          if (e.key === 'Escape') setEditing(false)
        }}
        onBlur={save}
        placeholder="Note for this game…"
        aria-label={`Note for ${game.gameName}`}
        className={`relative z-10 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] px-2 py-1 rounded border border-[var(--accent)] resize-none [field-sizing:content] ${compact ? 'w-40 sm:w-56' : 'w-full'}`}
      />
    )
  }
  const startEditing = () => { setDraft(note ?? ''); setEditing(true) }
  if (compact) {
    // On a narrow screen, the row hides the note's text and its own
    // delete button (no room) — so without this, deleting a note here
    // meant opening the editor, clearing the text, then blurring to save,
    // which dismisses the keyboard whether or not that was wanted. A
    // direct delete button skips all of that for the common case (reading
    // a note once it's done its job) while still leaving edit available
    // for when the note should stay.
    return note && onSaveNote ? (
      <span className="flex items-center gap-1">
        <button
          onClick={startEditing}
          aria-label={`Edit the note on ${game.gameName}`}
          title={note}
          className="relative z-10 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          ✎
        </button>
        <DeleteNote game={game} onSaveNote={onSaveNote} />
      </span>
    ) : (
      <button
        onClick={startEditing}
        aria-label={`Add a note to ${game.gameName}`}
        title="Add a note"
        className="relative z-10 text-xs text-[var(--icon-muted)] hover:text-[var(--text-primary)]">
        ✎
      </button>
    )
  }
  return note ? (
    <div className="relative z-10 flex items-start gap-1.5 min-w-0">
      <button
        onClick={startEditing}
        title="Edit note"
        className="min-w-0 text-left text-xs text-[var(--text-secondary)] italic whitespace-pre-line break-words hover:text-[var(--text-primary)]">
        ✎ {note}
      </button>
      <DeleteNote game={game} onSaveNote={onSaveNote} />
    </div>
  ) : (
    <button
      onClick={startEditing}
      aria-label={`Add a note to ${game.gameName}`}
      title="Add a note"
      className="relative z-10 self-start text-xs text-[var(--icon-muted)] hover:text-[var(--text-secondary)]">
      ✎ note
    </button>
  )
}

// Shown on every game — not just GMed titles, since any active game can
// use a short label (opponent group, device, whatever helps tell it apart
// at a glance). onSaveLabel is still optional so a caller can opt a card
// out entirely if it ever needs to.
export function TableLabelEditor({ game, label, onSaveLabel, compact }: { game: Pick<Game, 'id' | 'gameName'> } & { label?: string; onSaveLabel?: (id: string, text: string) => void; compact?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  if (!onSaveLabel) return null

  if (editing) {
    const save = () => { onSaveLabel(game.id, draft); setEditing(false) }
    return (
      <input
        autoFocus
        value={draft}
        maxLength={60}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') save()
          if (e.key === 'Escape') setEditing(false)
        }}
        onBlur={save}
        placeholder="Table label…"
        aria-label={`Table label for ${game.gameName}`}
        className={`relative z-10 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] px-2 py-0.5 rounded border border-[var(--accent)] ${compact ? 'w-20' : 'w-24'}`}
      />
    )
  }

  const startEditing = () => { setDraft(label ?? ''); setEditing(true) }
  return label ? (
    <button
      onClick={startEditing}
      title={compact ? label : 'Edit table label'}
      className={`relative z-10 shrink-0 font-semibold rounded bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] ${compact ? 'text-[10px] px-1 py-px max-w-[64px] truncate' : 'text-[11px] px-1.5 py-0.5'}`}>
      {label}
    </button>
  ) : compact ? (
    // A bare icon here used to have no border at all — easy to miss next to
    // a bold title, unlike the full card's clearly-bordered "+ label"
    // button. Same dashed-border treatment, just icon-only to fit the
    // tighter row.
    <button
      onClick={startEditing}
      aria-label={`Add a table label to ${game.gameName}`}
      title="Add a table label"
      className="relative z-10 shrink-0 text-[10px] text-[var(--text-tertiary)] hover:text-[var(--accent)] border border-dashed border-[var(--border-dashed)] hover:border-[var(--accent)] px-1 py-px rounded">
      🏷
    </button>
  ) : (
    <button
      onClick={startEditing}
      aria-label={`Add a table label to ${game.gameName}`}
      title="Add a table label — distinguishes this from your other parallel games of the title"
      className="relative z-10 shrink-0 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--accent)] border border-dashed border-[var(--border-dashed)] hover:border-[var(--accent)] px-1.5 py-0.5 rounded">
      + label
    </button>
  )
}

function DeleteNote({ game, onSaveNote }: { game: Game; onSaveNote: (id: string, text: string) => void }) {
  return (
    <button
      onClick={() => onSaveNote(game.id, '')}
      aria-label={`Delete the note on ${game.gameName}`}
      title="Delete note"
      className="relative z-10 shrink-0 text-[11px] leading-none text-[var(--icon-muted)] hover:text-red-500">
      ✕
    </button>
  )
}

// A game waiting for my move: a full card. `highlight` gives it the same
// gentle accent tint as the priority layout's active compact cards — used
// only for that layout's top strip; the classic grid never passes it, so
// its cards look exactly as they did before.
export default function GameCard({ game, priority, onCyclePriority, onOpen, onShowDetails, opponentSlowDays, deadlineSoonHours, note, onSaveNote, tableLabel, onSaveTableLabel, now, opened, backlogLists, gameTags, tournament, highlight }: GameItemProps & { highlight?: boolean }) {
  const soon = deadlineSoon(game, now, deadlineSoonHours * 3600_000)
  const slow = isOpponentSlow(game, opponentSlowDays, now)

  return (
    <div className={`relative rounded-lg border p-3.5 flex flex-col gap-2 transition-colors shadow-[0_1px_3px_rgba(0,0,0,0.05)] hover:border-[var(--accent-border-hover)]
      ${highlight && !opened ? 'bg-[var(--accent-tint)]' : 'bg-[var(--bg-surface)]'}
      ${opened ? 'opacity-55 hover:opacity-100 border-[var(--border-default)]' : soon !== null ? 'border-[var(--border-default)] border-l-[3px] border-l-red-500' : 'border-[var(--border-default)] border-l-[3px] border-l-[var(--accent)]'}`}>
      <CoverLink game={game} onOpen={onOpen} />
      <div className="flex items-center justify-between gap-2">
        {/* flex-wrap: a long tag name (or several) can outgrow what's left
            of the row next to the other badges — wrapping onto a second
            line keeps it inside the card instead of spilling past its edge. */}
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <Badge game={game} />
          <MoveCountBadge game={game} />
          <BacklogBadge lists={backlogLists} />
          <GameTagBadge tags={gameTags} />
          {tournament && <TournamentBadge tournament={tournament} small />}
        </div>
        <div className="flex items-center gap-2">
          {opened && <span className="text-[11px] text-[var(--text-tertiary)]">opened</span>}
          {soon !== null && !opened && (
            <span className="text-[11px] font-semibold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
              ⏱ {formatTimeRemaining(Math.round(soon / 1000))}
            </span>
          )}
          <HistoryLink game={game} />
          <PriorityButton game={game} priority={priority} onCyclePriority={onCyclePriority} />
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <GameName game={game} onShowDetails={onShowDetails} className="font-semibold text-[14px]" />
        {game.variant && <VariantTag variant={game.variant} />}
        <TableLabelEditor game={game} label={tableLabel} onSaveLabel={onSaveTableLabel} />
      </div>

      {game.players.length > 0 && (
        <div className="text-xs text-[var(--text-tertiary)] whitespace-normal break-words">
          with <PlayerNames platform={game.platform} names={game.players} avatars={game.playerAvatars} />
        </div>
      )}

      <NoteEditor game={game} note={note} onSaveNote={onSaveNote} />

      <ProgressBar game={game} />

      <span className={`text-xs ${(game.urgent || slow) && soon === null ? 'text-amber-500 font-medium' : 'text-[var(--text-tertiary)]'}`}>
        {game.lastMoveAgo}
      </span>
    </div>
  )
}

// One card in the "priority" layout's dense everything-else grid (see
// GameGrid) — a smaller GameCard with a rank number instead of the usual
// red/accent left border, covering both overflow your-turn games and
// waiting games alike so the two read as one continuous, ordered list.
// `waiting` (and `opened`) mark it as nothing-to-do-here with a plain
// background and a hollow rank badge instead; an active card (still your
// move) gets a gentle accent tint instead — the opposite of making the
// inactive ones fade out, which competed with the real urgency/slow-
// opponent indicators for attention.
export function GameCardCompact({ game, priority, onCyclePriority, onOpen, onShowDetails, opponentSlowDays, deadlineSoonHours, note, onSaveNote, tableLabel, onSaveTableLabel, now, opened, backlogLists, gameTags, tournament, rank, waiting }: GameItemProps & { rank: number; waiting?: boolean }) {
  const soon = deadlineSoon(game, now, deadlineSoonHours * 3600_000)
  const slow = isOpponentSlow(game, opponentSlowDays, now)
  const inactive = waiting || opened

  return (
    <div className={`relative rounded-lg border p-2.5 flex flex-col gap-1.5 transition-colors shadow-[0_1px_3px_rgba(0,0,0,0.05)] hover:border-[var(--accent-border-hover)]
      ${inactive ? 'bg-[var(--bg-surface)] border-[var(--border-default)]' : 'bg-[var(--accent-tint)] border-[var(--accent-border-hover)]'}
      ${!inactive && soon !== null ? 'border-l-[3px] border-l-red-500' : ''}`}>
      <span aria-label={`#${rank}`} className={`absolute -top-2 -left-2 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold leading-none
        ${inactive ? 'bg-transparent border border-[var(--border-default)] text-[var(--text-tertiary)]' : 'bg-[var(--accent)] text-white'}`}>
        {rank}
      </span>
      <CoverLink game={game} onOpen={onOpen} />
      {/* flex-wrap, not a straight justify-between: every badge here is
          shrink-0 (a pill's text truncating mid-word reads as broken, worse
          than a clipped card edge would), so with no wrap the left group's
          badges — platform, move count, backlog, tournament — simply
          overflowed into the right group's icons on a narrow phone instead
          of making room for them. Wrapping drops the right group to its own
          line below once they don't both fit, the same tradeoff GameRow
          already makes for its own name/icons row. */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {/* flex-wrap here too — this group wrapping to the row below (the
            outer flex-wrap, see the comment above) only helps once the
            whole group doesn't fit; without its own wrap, a long tag name
            inside it still had nowhere to go but past the card's edge. */}
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          <Badge game={game} small />
          <MoveCountBadge game={game} small />
          <BacklogBadge lists={backlogLists} small />
          <GameTagBadge tags={gameTags} small />
          {tournament && <TournamentBadge tournament={tournament} small />}
        </div>
        <div className="flex items-center gap-1.5">
          {opened && <span className="text-[10px] text-[var(--text-tertiary)]">opened</span>}
          {soon !== null && !opened && (
            <span className="text-[10px] font-semibold text-red-600 bg-red-50 px-1 py-0.5 rounded">
              ⏱ {formatTimeRemaining(Math.round(soon / 1000))}
            </span>
          )}
          <HistoryLink game={game} />
          <PriorityButton game={game} priority={priority} onCyclePriority={onCyclePriority} />
        </div>
      </div>

      <div className="flex items-center gap-1 min-w-0">
        <GameName game={game} onShowDetails={onShowDetails} className="font-medium text-xs" />
        {game.variant && <VariantTag variant={game.variant} />}
        <TableLabelEditor game={game} label={tableLabel} onSaveLabel={onSaveTableLabel} compact />
      </div>

      {game.players.length > 0 && (
        <div className="text-[11px] text-[var(--text-tertiary)] whitespace-normal break-words">
          {waiting ? 'waiting for ' : 'with '}
          <PlayerNames platform={game.platform} names={game.players} avatars={game.playerAvatars} highlight={waiting ? game.currentPlayer : undefined} />
        </div>
      )}

      <NoteEditor game={game} note={note} onSaveNote={onSaveNote} />

      <div className="flex items-center justify-between gap-2">
        <ProgressBar game={game} compact />
        <span className={`shrink-0 text-[10px] ${waiting && slow ? 'text-amber-500 font-medium' : 'text-[var(--text-tertiary)]'}`}>
          {waiting && slow ? '⏱ ' : ''}{game.lastMoveAgo}
        </span>
      </div>
    </div>
  )
}

// A game waiting for someone else: one compact row
export function GameRow({ game, priority, onCyclePriority, onOpen, onShowDetails, opponentSlowDays, note, onSaveNote, tableLabel, onSaveTableLabel, now, opened, backlogLists, gameTags, tournament }: GameItemProps) {
  // "Slow" (an overdue opponent) means nothing for a lobby that hasn't
  // started — there's no opponent mid-turn to be slow.
  const slow = !game.pending && isOpponentSlow(game, opponentSlowDays, now)
  return (
    <div className={`relative flex flex-wrap items-center gap-2 px-3 py-2 rounded-md border hover:border-[var(--accent-border-hover)] transition-colors
      ${slow ? 'bg-amber-50/40' : 'bg-[var(--bg-surface)]'} ${slow ? 'border-amber-200' : 'border-[var(--border-subtle)]'} ${opened ? 'opacity-55 hover:opacity-100' : ''}`}>
      <CoverLink game={game} onOpen={onOpen} />
      <Badge game={game} small />
      <MoveCountBadge game={game} small />
      <BacklogBadge lists={backlogLists} small />
      <GameTagBadge tags={gameTags} small />
      {tournament && <TournamentBadge tournament={tournament} small />}
      {/* A floor instead of min-w-0: once every shrink-0 sibling after this
          (timestamp, progress, icon buttons) no longer fits alongside a
          readable name, they wrap to their own line below — rather than
          this zone shrinking the name down past legibility to keep everyone
          on one line, as it did when it only had overflow-hidden */}
      <div className="min-w-[140px] flex-1 overflow-hidden">
        <div className="flex items-baseline gap-2">
          <GameName game={game} onShowDetails={onShowDetails} className="text-sm" />
          {game.variant && <VariantTag variant={game.variant} />}
          <TableLabelEditor game={game} label={tableLabel} onSaveLabel={onSaveTableLabel} compact />
          {/* Just the text here — its own edit/delete icons are the compact
              NoteEditor below, shown at every width, not only md:inline */}
          {note && <span className="hidden md:inline text-xs text-[var(--text-secondary)] italic whitespace-pre-line break-words">{note}</span>}
        </div>
        {game.pending ? (
          <div className="text-xs text-[var(--text-tertiary)] whitespace-normal break-words">
            {game.currentPlayer ?? 'Waiting to start'}
            {game.players.length > 0 && (
              <> · with <PlayerNames platform={game.platform} names={game.players} avatars={game.playerAvatars} /></>
            )}
          </div>
        ) : game.players.length > 0 && (
          <div className="text-xs text-[var(--text-tertiary)] whitespace-normal break-words">
            waiting for <PlayerNames platform={game.platform} names={game.players} avatars={game.playerAvatars} highlight={game.currentPlayer} />
          </div>
        )}
        {/* On a narrow screen there is no room for the note beside the name
            (md:inline above), so it gets its own line here instead of being
            reduced to a bare ✎ — otherwise a note written on the game's page
            looks missing on a phone or tablet. */}
        {note && <div className="md:hidden text-xs text-[var(--text-secondary)] italic whitespace-pre-line break-words">{note}</div>}
      </div>
      <span className={`shrink-0 text-xs ${slow ? 'text-amber-600 font-medium' : 'text-[var(--text-tertiary)]'}`}>
        {slow ? '⏱ ' : ''}{game.lastMoveAgo}
      </span>
      {/* Neither means anything before a lobby has actually started — no
          turns taken yet to estimate progress from, and no round played
          yet to leave a note about. */}
      {!game.pending && <ProgressBar game={game} compact />}
      {!game.pending && <NoteEditor game={game} note={note} onSaveNote={onSaveNote} compact />}
      <HistoryLink game={game} />
      <PriorityButton game={game} priority={priority} onCyclePriority={onCyclePriority} />
    </div>
  )
}
