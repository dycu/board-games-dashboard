import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RecentlyStarted, { startedLabel } from '@/components/RecentlyStarted'
import type { StartedGame } from '@/lib/startedGames/diff'
import type { Platform } from '@/lib/types'

const ALL: Platform[] = ['bga', 'yucata', 'rally']
const started = (id: string, over: Partial<StartedGame> = {}): StartedGame => ({
  id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, at: new Date().toISOString(), wasWaiting: false, ...over,
})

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
    const { container } = render(<RecentlyStarted games={null} active={null} platforms={ALL} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('explains itself when nothing has been recorded yet', () => {
    render(<RecentlyStarted games={[]} active={[]} platforms={ALL} />)
    expect(screen.getByText(/No starts recorded yet/)).toBeInTheDocument()
  })

  it('lists the started games with when, a link to each, and marks those that were waiting', () => {
    render(<RecentlyStarted games={[started('a', { wasWaiting: true }), started('b')]} active={[]} platforms={ALL} />)
    expect(screen.getByText('Recently started · 2')).toBeInTheDocument()
    expect(screen.getByText('Game a')).toBeInTheDocument()
    expect(screen.getAllByText('was waiting')).toHaveLength(1)
    expect(screen.getAllByText(/started today/)).toHaveLength(2)
    expect(screen.getAllByRole('link', { name: /Game/ }).length).toBe(2)
  })

  it('"Were waiting" narrows the list to lobbies that began, and is only offered when there are some', async () => {
    const { rerender } = render(<RecentlyStarted games={[started('a')]} active={[]} platforms={ALL} />)
    expect(screen.queryByRole('button', { name: 'Were waiting' })).toBeNull()
    rerender(<RecentlyStarted games={[started('a', { wasWaiting: true }), started('b')]} active={[]} platforms={ALL} />)
    await userEvent.click(screen.getByRole('button', { name: 'Were waiting' }))
    expect(screen.getByText('Recently started · 1')).toBeInTheDocument()
    expect(screen.queryByText('Game b')).toBeNull()
  })

  it('follows the page\'s platform filter', () => {
    render(<RecentlyStarted games={[started('a'), started('y', { platform: 'yucata' })]} active={[]} platforms={['yucata']} />)
    expect(screen.getByText('Game y')).toBeInTheDocument()
    expect(screen.queryByText('Game a')).toBeNull()
  })

  it('shows the first few and the rest on request', async () => {
    const many = Array.from({ length: 12 }, (_, i) => started(`g${i}`))
    render(<RecentlyStarted games={many} active={[]} platforms={ALL} />)
    expect(screen.getAllByText(/^Game g/)).toHaveLength(8)
    await userEvent.click(screen.getByRole('button', { name: 'Show all 12' }))
    expect(screen.getAllByText(/^Game g/)).toHaveLength(12)
  })

  it('adds the running games a site dates since yesterday, saying created where it only knows that', () => {
    const now = new Date()
    const active = [
      { id: 'b1', platform: 'bga' as const, gameName: 'Dated start', gameUrl: 'https://x/b1', startedAt: now.toISOString() },
      { id: 'h1', platform: 'hansa' as const, gameName: 'Dated creation', gameUrl: 'https://x/h1', createdAt: now.toISOString() },
    ]
    render(<RecentlyStarted games={[]} active={active} platforms={['bga', 'hansa']} />)
    expect(screen.getByText('Recently started · 2')).toBeInTheDocument()
    expect(screen.getAllByText(/started today/)).toHaveLength(1)
    expect(screen.getAllByText(/created today/)).toHaveLength(1)
  })
})
