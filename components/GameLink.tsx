import { Platform } from '@/lib/types'

export const SMALL_BUTTON = 'text-xs font-medium px-2.5 py-1 rounded-md bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)] whitespace-nowrap'

// Lives with the played games so lib code can use it too; re-exported for the pages that import it from here
export { playedGameUrl } from '@/lib/backlog/played'

export default function GameLink({ url, platform }: { url: string; platform: Platform }) {
  return (
    <a
      href={url}
      target={platform === 'bga' ? '_self' : '_blank'}
      rel="noopener noreferrer"
      title="Open the game's page"
      className={SMALL_BUTTON}
    >
      Game ↗
    </a>
  )
}
