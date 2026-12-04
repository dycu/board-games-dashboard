import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GameHistoryPage from '@/app/history/game/page'
import { ReminderHides } from '@/lib/backlog/longNotPlayed'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  usePathname: () => '/history/game',
  useSearchParams: () => new URLSearchParams('platform=bga&name=Wingspan'),
}))
// Keeps the page off the real multi-platform history and active-games fetches
jest.mock('@/hooks/useFinishedGamesData', () => ({
  useFinishedGamesData: () => ({ data: { games: [], errors: [], fetchedAt: new Date().toISOString() }, isLoading: false, lastError: null, platformStatuses: {}, refresh: jest.fn() }),
  readFinishedGamesCache: () => null,
}))
jest.mock('@/hooks/useActiveSnapshot', () => ({
  useActiveSnapshot: () => [],
}))

function mockFetch(hides: ReminderHides) {
  global.fetch = jest.fn(async (url: string) => {
    if (url === '/api/reminders') return { ok: true, json: async () => ({ hides }) }
    if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
    if (url.startsWith('/api/game-search')) return { ok: true, json: async () => ({ results: [], errors: [] }) }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
}

const DAY = 864e5

describe('History game page reminder line', () => {
  it('shows a game hidden for good, and Restore brings it back to the reminders', async () => {
    mockFetch({ 'bga:wingspan': 0 })
    render(<GameHistoryPage />)
    expect(await screen.findByText('Hidden from reminders')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Restore' }))

    const post = (global.fetch as jest.Mock).mock.calls.find(([url, init]) => url === '/api/reminders' && init?.method === 'POST')
    expect(post).toBeDefined()
    expect(JSON.parse(post![1].body)).toEqual({ action: 'restore', key: 'bga:wingspan' })
    await waitFor(() => expect(screen.queryByText('Hidden from reminders')).toBeNull())
  })

  it('shows until when a snoozed game is snoozed', async () => {
    const until = Date.now() + 10 * DAY
    mockFetch({ 'bga:wingspan': until })
    render(<GameHistoryPage />)
    expect(await screen.findByText(`Snoozed in reminders until ${new Date(until).toLocaleDateString()}`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument()
  })

  it('shows nothing when the game is not hidden, or its snooze has run out', async () => {
    mockFetch({ 'bga:wingspan': Date.now() - DAY, 'bga:other': 0 })
    render(<GameHistoryPage />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/reminders'))
    // Let the hides load and render before checking that nothing shows
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Wingspan' })).toBeInTheDocument())
    await new Promise(r => setTimeout(r, 0))
    expect(screen.queryByText(/reminders/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  })
})
