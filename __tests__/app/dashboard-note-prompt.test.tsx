import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

  describe('a note that already exists', () => {
    const puts = () => (global.fetch as jest.Mock).mock.calls.filter(c => c[1]?.method === 'PUT')
    const withNote = (notes: Record<string, string>, delayNotes?: Promise<void>) => {
      global.fetch = jest.fn(async (url: string) => {
        if (url === '/api/notes' && delayNotes) await delayNotes
        return { ok: true, json: async () => ({ notes, items: [] }) }
      }) as unknown as typeof fetch
    }

    it('is left alone when the prompt is dismissed unchanged', async () => {
      withNote({ 'bga:1': 'build the farm first' })
      setup({ openedAgo: 60_000, fetchAgo: 5_000 })
      render(<DashboardPage />)
      await userEvent.click(await screen.findByRole('button', { name: /^(Edit the note on|Add a note to) Wingspan/ }))
      expect(await screen.findByDisplayValue('build the farm first')).toBeInTheDocument()
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByDisplayValue('build the farm first')).toBeNull())
      expect(puts()).toHaveLength(0) // nothing was written, so nothing could be lost
    })

    it('is not shown a prompt for before the notes have loaded, so an empty draft can never delete it', async () => {
      let release!: () => void
      withNote({ 'bga:1': 'build the farm first' }, new Promise<void>(r => { release = r }))
      setup({ openedAgo: 60_000, fetchAgo: 5_000 })
      render(<DashboardPage />)
      await act(async () => { await new Promise(r => setTimeout(r, 20)) })
      expect(screen.queryByRole('button', { name: /Note for Wingspan/ })).toBeNull()
      await act(async () => { release() })
      expect(await screen.findByRole('button', { name: /Note for Wingspan/ })).toBeInTheDocument()
      expect(puts()).toHaveLength(0)
    })

    it('can still be changed and deleted from the prompt on purpose', async () => {
      withNote({ 'bga:1': 'build the farm first' })
      setup({ openedAgo: 60_000, fetchAgo: 5_000 })
      render(<DashboardPage />)
      await userEvent.click(await screen.findByRole('button', { name: /^(Edit the note on|Add a note to) Wingspan/ }))
      await userEvent.click(await screen.findByRole('button', { name: 'Delete the note on Wingspan' }))
      await waitFor(() => expect(puts()).toHaveLength(1))
      expect(JSON.parse(puts()[0][1].body)).toEqual({ id: 'bga:1', text: '' })
    })

    it('a new note typed into the prompt is saved', async () => {
      withNote({})
      setup({ openedAgo: 60_000, fetchAgo: 5_000 })
      render(<DashboardPage />)
      await userEvent.click(await screen.findByRole('button', { name: /^(Edit the note on|Add a note to) Wingspan/ }))
      await userEvent.type(await screen.findByRole('textbox'), 'take the long route')
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(puts()).toHaveLength(1))
      expect(JSON.parse(puts()[0][1].body)).toEqual({ id: 'bga:1', text: 'take the long route' })
    })
  })
})
