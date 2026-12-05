import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecentlyStarted, { startedLabel } from '@/components/RecentlyStarted'
import type { StartedGame } from '@/lib/startedGames/diff'
import type { Game, Platform } from '@/lib/types'

jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
jest.mock('@/components/PlayerHoverCard', () => ({ __esModule: true, default: ({ name }: { name: string }) => <span>{name}</span> }))

const ALL: Platform[] = ['bga', 'yucata', 'rally']
const NOW = new Date()
const FROM = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate())
const started = (id: string, over: Partial<StartedGame> = {}): StartedGame => ({
  id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, at: NOW.toISOString(), wasWaiting: false, ...over,
})
const keepAll = () => true
const noTags = () => [] as string[]

function show(over: Partial<Parameters<typeof RecentlyStarted>[0]> = {}) {
  return render(<RecentlyStarted recorded={[]} active={[]} from={FROM} to={NOW} platforms={ALL} keep={keepAll} tagsOf={noTags} {...over} />)
}

describe('startedLabel', () => {
  const now = new Date(2026, 11, 5, 15, 0)
  it('says today, yesterday, or the date', () => {
    expect(startedLabel(new Date(2026, 11, 5, 9, 30).toISOString(), now)).toMatch(/^today /)
    expect(startedLabel(new Date(2026, 11, 4, 23, 50).toISOString(), now)).toMatch(/^yesterday /)
    expect(startedLabel(new Date(2026, 11, 1, 9, 30).toISOString(), now)).not.toMatch(/today|yesterday/)
  })
})

describe('RecentlyStarted', () => {
  it('renders nothing until the list has loaded', () => {
    const { container } = show({ recorded: null })
    expect(container).toBeEmptyDOMElement()
  })

  it('explains itself when nothing has been recorded yet', () => {
    show()
    expect(screen.getByText(/No starts recorded yet/)).toBeInTheDocument()
  })

  it('says so when nothing started in the chosen period', () => {
    show({ recorded: [started('old', { at: new Date(2020, 0, 1).toISOString() })] })
    expect(screen.getByText('Nothing started in this period.')).toBeInTheDocument()
  })

  it('lists the started games with when, a link to each, and marks those that were waiting', () => {
    show({ recorded: [started('a', { wasWaiting: true }), started('b')] })
    expect(screen.getByText('Recently started · 2')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Game a' })).toHaveAttribute('href', expect.stringContaining('/history/game'))
    expect(screen.getAllByText('was waiting')).toHaveLength(1)
    expect(screen.getAllByText(/started today/)).toHaveLength(2)
  })

  it('shows the players with a card each, and the game\'s tags', () => {
    show({
      recorded: [started('a', { players: ['alice', 'bob'] })],
      tagsOf: () => ['live'],
    })
    expect(screen.getByText(/with/)).toBeInTheDocument()
    expect(screen.getByText('alice')).toBeInTheDocument()
    expect(screen.getByText('bob')).toBeInTheDocument()
    expect(screen.getByText(/live/)).toBeInTheDocument()
  })

  it('only lists what started inside the period', () => {
    const yesterday = new Date(FROM.getTime() - 3600_000).toISOString()
    show({ recorded: [started('today'), started('earlier', { at: yesterday })] })
    expect(screen.getByText('Game today')).toBeInTheDocument()
    expect(screen.queryByText('Game earlier')).toBeNull()
  })

  it('"Were waiting" narrows the list to lobbies that began, and is only offered when there are some', async () => {
    const { rerender } = show({ recorded: [started('a')] })
    expect(screen.queryByRole('button', { name: 'Were waiting' })).toBeNull()
    rerender(<RecentlyStarted recorded={[started('a', { wasWaiting: true }), started('b')]} active={[]} from={FROM} to={NOW} platforms={ALL} keep={keepAll} tagsOf={noTags} />)
    await userEvent.click(screen.getByRole('button', { name: 'Were waiting' }))
    expect(screen.getByText('Recently started · 1')).toBeInTheDocument()
    expect(screen.queryByText('Game b')).toBeNull()
  })

  it('follows the page\'s platform and Favorite/tag filters', () => {
    show({ recorded: [started('a'), started('y', { platform: 'yucata' }), started('hidden')], platforms: ['bga', 'yucata'], keep: g => g.gameName !== 'Game hidden' })
    expect(screen.getByText('Game a')).toBeInTheDocument()
    expect(screen.getByText('Game y')).toBeInTheDocument()
    expect(screen.queryByText('Game hidden')).toBeNull()
    show({ recorded: [started('r', { platform: 'rally' })], platforms: ['bga'] })
    expect(screen.queryByText('Game r')).toBeNull()
  })

  it('adds the running games a site dates, saying created where it only knows that', () => {
    const base = { gameUrl: 'https://x', players: [] as string[] }
    const active: Pick<Game, 'id' | 'platform' | 'gameName' | 'gameUrl' | 'players' | 'startedAt' | 'createdAt'>[] = [
      { ...base, id: 'b1', platform: 'bga', gameName: 'Dated start', startedAt: NOW.toISOString() },
      { ...base, id: 'h1', platform: 'rally', gameName: 'Dated creation', createdAt: NOW.toISOString() },
    ]
    show({ active })
    expect(screen.getByText('Recently started · 2')).toBeInTheDocument()
    expect(screen.getAllByText(/started today/)).toHaveLength(1)
    expect(screen.getAllByText(/created today/)).toHaveLength(1)
  })

  it('shows the first few and the rest on request', async () => {
    show({ recorded: Array.from({ length: 12 }, (_, i) => started(`g${i}`)) })
    expect(screen.getAllByRole('link', { name: /^Game g/ })).toHaveLength(8)
    await userEvent.click(screen.getByRole('button', { name: 'Show all 12' }))
    expect(screen.getAllByRole('link', { name: /^Game g/ })).toHaveLength(12)
  })
})
