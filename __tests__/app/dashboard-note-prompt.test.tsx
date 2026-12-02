import { render, screen } from '@testing-library/react'
import DashboardPage from '@/app/page'
import { Game, GamesApiResponse } from '@/lib/types'

// The dashboard with its data hook stubbed, to see the note chip appear for a game that was
// opened from here and has just been seen to have moved
const useGamesDataMock = jest.fn()
jest.mock('@/hooks/useGamesData', () => ({ ...jest.requireActual('@/hooks/useGamesData'), useGamesData: () => useGamesDataMock() }))
jest.mock('@/components/GameGrid', () => ({ __esModule: true, default: () => <div data-testid="grid" /> }))
jest.mock('@/hooks/usePrefs', () => ({ usePrefs: () => ({ prefs: { pins: [], sunk: [], filter: {}, disabledPlatforms: [] }, updatePrefs: jest.fn() }) }))

const game = (id: string, myTurn: boolean): Game => ({
  id, platform: 'bga', gameName: 'Wingspan', myTurn, lastMoveAt: new Date(), lastMoveAgo: '', urgent: false,
  gameUrl: 'https://x', platformUrl: 'https://x', players: ['alice'],
})

function setup({ openedAgo, fetchAgo, departed = [] }: { openedAgo: number; fetchAgo: number; departed?: unknown[] }) {
  const now = Date.now()
  localStorage.setItem('dismissed-games', JSON.stringify({ 'bga:1': { openedAt: now - openedAgo } }))
  const data: GamesApiResponse = { games: [game('bga:1', false)], errors: [], fetchedAt: new Date().toISOString() } as GamesApiResponse
  useGamesDataMock.mockReturnValue({
    displayedData: data, isRefreshing: false, lastError: null, platformStatuses: {}, cachedAt: null,
    freshDataVersion: 1, freshDataStartedAt: now - fetchAgo, triggerRefresh: jest.fn(), departedGames: departed,
  })
}

beforeEach(() => {
  localStorage.clear()
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items: [] }) })) as unknown as typeof fetch
})

describe('Dashboard note prompt', () => {
  it('shows the note chip for a game opened from the dashboard once a fetch shows its move', async () => {
    setup({ openedAgo: 60_000, fetchAgo: 5_000 })
    render(<DashboardPage />)
    expect(await screen.findByRole('button', { name: /Note for Wingspan/ })).toBeInTheDocument()
  })

  it('still shows it when that fetch started a minute ago (slow refresh, or the tab was in the background)', async () => {
    setup({ openedAgo: 5 * 60_000, fetchAgo: 60_000 })
    render(<DashboardPage />)
    expect(await screen.findByRole('button', { name: /Note for Wingspan/ })).toBeInTheDocument()
  })

  const ended = [{ id: 'bga:2', gameName: 'Azul', platform: 'bga', gameUrl: 'https://x/2', players: ['bob'] }]

  it('offers to rate a game that just finished, at the top', async () => {
    setup({ openedAgo: 0, fetchAgo: 0, departed: ended })
    localStorage.removeItem('dismissed-games')
    render(<DashboardPage />)
    const rate = await screen.findByRole('button', { name: 'Rate it' })
    expect(rate.closest('[role="status"]')?.className).toMatch(/\bfixed\b/)
  })

  it('gives way to the note prompt instead of sitting on top of it', async () => {
    setup({ openedAgo: 60_000, fetchAgo: 5_000, departed: ended })
    render(<DashboardPage />)
    expect(await screen.findByRole('button', { name: /Note for Wingspan/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rate it' })).toBeNull()
  })
})
