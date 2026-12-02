// The map/scenario of a game that is one title across many (choochoo.games) —
// a quiet tag beside the name, since grouping, tags and the backlog all treat it
// as the one game.
export default function VariantTag({ variant }: { variant: string }) {
  return (
    <span
      title={`Map: ${variant}`}
      className="shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] whitespace-nowrap"
    >
      {variant}
    </span>
  )
}
