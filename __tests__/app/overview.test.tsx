import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OverviewPage from '@/app/overview/page'
import { resetActiveSnapshotCache } from '@/hooks/useActiveSnapshot'
import { resetStartedGamesCache as resetStartedCache } from '@/hooks/useStartedGames'
import { DEFAULT_PREFS, FinishedGame, UserPrefs } from '@/lib/types'

const fg = (id: string, platform: FinishedGame['platform'], gameName: string): FinishedGame => ({
  id, platform, gameName, completedAt: new Date(), completedAgo: '1h ago', gameUrl: `https://example.com/${id}`,
})

const games = [fg('1', 'bga', 'Pax'), fg('2', 'yucata', 'Navegador'), fg('3', 'rally', 'Maria')]

// A real useState so clicking a chip actually re-renders the page, the same
// way the real usePrefs's own state update does; seeded per-test from
// initialPrefs, read fresh on each render() since that's a new component tree.
let initialPrefs: UserPrefs = DEFAULT_PREFS
const mockUpdatePrefs = jest.fn()
// Most tests use the default 3 games above; the period-filtering tests
// swap this out for their own list rather than mutating the shared one.
let currentGames: FinishedGame[] = games

jest.mock('@/hooks/useFinishedGamesData', () => ({
  useFinishedGamesData: () => ({
    data: { games: currentGames, errors: [], fetchedAt: new Date().toISOString() },
    isLoading: false,
    lastError: null,
    platformStatuses: {},
    refresh: jest.fn(),
  }),
  readFinishedGamesCache: () => null,
}))
jest.mock('@/hooks/usePrefs', () => ({
  usePrefs: () => {
    const [prefs, setPrefs] = useState(() => initialPrefs)
    return { prefs, updatePrefs: (p: UserPrefs) => { mockUpdatePrefs(p); setPrefs(p) } }
  },
}))
let listsForImpl: (platform: string, gameName: string) => string[] = () => []
jest.mock('@/hooks/useBacklog', () => ({
  useBacklog: () => ({ items: [], error: null, listsFor: (p: string, n: string) => listsForImpl(p, n), add: jest.fn(), isAdding: () => false }),
}))
jest.mock('@/hooks/useBgaPlayTotals', () => ({
  useBgaPlayTotals: () => null,
  totalsOf: () => [],
}))
// Not under test here (see hooks/__tests__/useAchievementUnlocks.test.ts) —
// mocked out so it doesn't fire a real, unmocked fetch on every render
jest.mock('@/hooks/useAchievements', () => ({
  useAchievements: () => ({ achievements: [], error: null, create: jest.fn(), remove: jest.fn(), markAchieved: jest.fn(), reload: jest.fn() }),
}))

beforeEach(() => {
  resetActiveSnapshotCache()
  initialPrefs = DEFAULT_PREFS
  listsForImpl = () => []
  currentGames = games
  mockUpdatePrefs.mockClear()
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ recent: null }) })) as unknown as typeof fetch
})

// "Pax" etc. each show up twice (the finished-game card list and the
// Summary card's per-game breakdown table), and "All" is ambiguous with
// PeriodSummary's own "All time" preset — so these check counts/game-shaped
// text rather than a single unique element.
const shown = (name: string) => screen.queryAllByText(name).length > 0

describe('OverviewPage platform filter', () => {
  it('shows every platform by default', () => {
    render(<OverviewPage />)
    expect(shown('Pax')).toBe(true)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(true)
  })

  it('builds an arbitrary subset by toggling platforms on one at a time, and saves it', async () => {
    initialPrefs = { ...DEFAULT_PREFS, historyPlatformFilter: ['bga'] }
    render(<OverviewPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Yucata (1)' }))

    expect(shown('Pax')).toBe(true)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(false)
    expect(mockUpdatePrefs).toHaveBeenCalledWith(expect.objectContaining({ historyPlatformFilter: ['bga', 'yucata'] }))
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ historyPlatformFilter: ['bga', 'yucata'] }),
    }))
  })

  it('dropping one platform out of "All" leaves the rest shown, not just that one', async () => {
    render(<OverviewPage />)
    await userEvent.click(screen.getByRole('button', { name: 'Rally (1)' }))

    expect(shown('Pax')).toBe(true)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(false)
    // every site has a chip now (even ones with no games), so "the rest" is all of them
    const saved = mockUpdatePrefs.mock.calls.at(-1)![0].historyPlatformFilter as string[]
    expect(saved).toEqual(expect.arrayContaining(['bga', 'yucata', 'tabletapas']))
    expect(saved).not.toContain('rally')
  })

  it('restores a previously saved filter instead of always defaulting to all platforms', () => {
    initialPrefs = { ...DEFAULT_PREFS, historyPlatformFilter: ['yucata'] }
    render(<OverviewPage />)
    expect(shown('Pax')).toBe(false)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(false)
  })

  it('"All" resets back to every platform and saves the empty/all state', async () => {
    initialPrefs = { ...DEFAULT_PREFS, historyPlatformFilter: ['yucata'] }
    render(<OverviewPage />)
    await userEvent.click(screen.getByRole('button', { name: 'All (3)' }))

    expect(shown('Pax')).toBe(true)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(true)
    expect(mockUpdatePrefs).toHaveBeenCalledWith(expect.objectContaining({ historyPlatformFilter: [] }))
  })

  it('clicking "All" while already showing every platform hides everything', async () => {
    render(<OverviewPage />)
    await userEvent.click(screen.getByRole('button', { name: 'All (3)' }))

    expect(shown('Pax')).toBe(false)
    expect(shown('Navegador')).toBe(false)
    expect(shown('Maria')).toBe(false)
    expect(mockUpdatePrefs).toHaveBeenCalledWith(expect.objectContaining({ historyPlatformFilter: null }))
  })
})

describe('OverviewPage Favorite/GM filter', () => {
  it('shows every game when off, regardless of backlog list', () => {
    listsForImpl = () => []
    render(<OverviewPage />)
    expect(shown('Pax')).toBe(true)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(true)
  })

  it('keeps a game in either Favorite or GM, dropping the rest, and saves the toggle', async () => {
    listsForImpl = (platform, name) => {
      if (platform === 'bga' && name === 'Pax') return ['favorite']
      if (platform === 'rally' && name === 'Maria') return ['gm']
      return []
    }
    render(<OverviewPage />)
    await userEvent.click(screen.getByRole('button', { name: /Favorite\/GM/ }))

    expect(shown('Pax')).toBe(true)
    expect(shown('Maria')).toBe(true)
    expect(shown('Navegador')).toBe(false)
    expect(mockUpdatePrefs).toHaveBeenCalledWith(expect.objectContaining({ historyBacklogFilter: true }))
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ historyBacklogFilter: true }),
    }))
  })

  it('restores a previously saved toggle instead of always defaulting to off', () => {
    initialPrefs = { ...DEFAULT_PREFS, historyBacklogFilter: true }
    listsForImpl = (platform, name) => (platform === 'yucata' && name === 'Navegador' ? ['favorite'] : [])
    render(<OverviewPage />)
    expect(shown('Pax')).toBe(false)
    expect(shown('Navegador')).toBe(true)
    expect(shown('Maria')).toBe(false)
  })

  it('toggling it back off restores every game and saves', async () => {
    initialPrefs = { ...DEFAULT_PREFS, historyBacklogFilter: true }
    listsForImpl = (platform, name) => (platform === 'yucata' && name === 'Navegador' ? ['favorite'] : [])
    render(<OverviewPage />)
    await userEvent.click(screen.getByRole('button', { name: /Favorite\/GM/ }))

    expect(shown('Pax')).toBe(true)
    expect(shown('Maria')).toBe(true)
    expect(mockUpdatePrefs).toHaveBeenCalledWith(expect.objectContaining({ historyBacklogFilter: false }))
  })
})

describe('OverviewPage finished-games search', () => {
  it('filters the list by name without touching the Summary breakdown above it', async () => {
    render(<OverviewPage />)
    const list = screen.getByText(/Finished games/).closest('section')!
    await userEvent.type(screen.getByLabelText('Filter finished games'), 'pax')

    expect(within(list).queryByText('Pax')).toBeInTheDocument()
    expect(within(list).queryByText('Navegador')).toBeNull()
    expect(within(list).queryByText('Maria')).toBeNull()
    // Still in the Summary card's own breakdown table, unaffected by this search box
    expect(shown('Navegador')).toBe(true)
  })

  it('shows a "no games match" message for a search with no hits, not the generic empty state', async () => {
    render(<OverviewPage />)
    await userEvent.type(screen.getByLabelText('Filter finished games'), 'zzz-no-match')
    expect(screen.getByText(/No games match "zzz-no-match"/)).toBeInTheDocument()
  })
})

describe('OverviewPage period consistency', () => {
  it('narrows the finished-games list to the Summary card\'s own period, not just the Summary itself', async () => {
    const old: FinishedGame = { ...fg('4', 'bga', 'Old Game'), completedAt: new Date(Date.now() - 60 * 86_400_000) }
    currentGames = [...games, old]
    render(<OverviewPage />)

    // Default preset is 7d — a 60-day-old game used to still show in the
    // list below even though the Summary above it already excluded it
    expect(shown('Old Game')).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'All time' }))
    expect(shown('Old Game')).toBe(true)
  })
})

describe('OverviewPage pagination and period placement', () => {
  const many = Array.from({ length: 45 }, (_, i) => fg(`m${i}`, 'bga', `Title ${String(i).padStart(2, '0')}`))

  it('pages the finished-games list instead of loading more', async () => {
    currentGames = many
    render(<OverviewPage />)
    expect(screen.queryByRole('button', { name: /Load more/ })).toBeNull()
    expect(screen.getByRole('navigation', { name: 'Finished games' })).toBeInTheDocument()
    expect(screen.getByText('1–20 of 45')).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Finished games' })).getByRole('button', { name: 'Next page' }))
    expect(screen.getByText('21–40 of 45')).toBeInTheDocument()
  })

  it('puts the period picker above both the summary and the list, as a single picker', () => {
    currentGames = many
    render(<OverviewPage />)
    const pickers = screen.getAllByRole('button', { name: 'All time' })
    expect(pickers).toHaveLength(1)
    const summary = screen.getByRole('heading', { name: 'Summary' })
    const list = screen.getByRole('tab', { name: /Finished games ·/ })
    expect(pickers[0].compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(pickers[0].compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('OverviewPage list tabs', () => {
  const startedResponse = (url: string) => ({
    ok: true,
    json: async () => (url === '/api/started-games'
      ? { games: [{ id: 'bga:9', platform: 'bga', gameName: 'Started game', gameUrl: 'https://x/9', at: new Date(Date.now() - 60_000).toISOString(), wasWaiting: true, players: ['alice'] }], fetchedAt: null }
      : { recent: null }),
  })

  beforeEach(() => {
    global.fetch = jest.fn(async (url: string) => startedResponse(url)) as unknown as typeof fetch
    resetStartedCache()
  })

  it('opens on the finished games, with both tabs counted', async () => {
    render(<OverviewPage />)
    expect(screen.getByRole('tab', { name: /Finished games · 3/ })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('tab', { name: /Recently started · \d/ })).toHaveAttribute('aria-selected', 'false')
  })

  it('switches to the started games, which follow the period, and saves the choice', async () => {
    render(<OverviewPage />)
    await userEvent.click(await screen.findByRole('tab', { name: /Recently started/ }))
    expect(await screen.findByText('Started game')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Filter finished games' })).toBeNull() // the finished list is not the one shown
    expect(mockUpdatePrefs).toHaveBeenCalledWith(expect.objectContaining({ historyListTab: 'started' }))
  })

  it('opens on the started games for a one-day period, unless a tab was chosen', async () => {
    initialPrefs = { ...DEFAULT_PREFS, summaryPeriod: 'yesterday' }
    render(<OverviewPage />)
    expect(await screen.findByRole('tab', { name: /Recently started/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('keeps a tab that was chosen, whatever the period', async () => {
    initialPrefs = { ...DEFAULT_PREFS, summaryPeriod: 'today', historyListTab: 'finished' }
    render(<OverviewPage />)
    expect(await screen.findByRole('tab', { name: /Finished games/ })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('OverviewPage Rate button', () => {
  it('is greyed out, and says how it was rated, for a game that already has a rating', async () => {
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/ranking?only=reactions' ? { reactions: { '1': '++', '3': '-' } } : { recent: null }),
    })) as unknown as typeof fetch
    render(<OverviewPage />)
    const rated = await screen.findByRole('button', { name: 'Rate Pax again' })
    expect(rated).toHaveTextContent('Rated ++')
    expect(rated).toHaveClass('opacity-50')
    expect(await screen.findByRole('button', { name: 'Rate Maria again' })).toHaveTextContent('Rated −')
    // the one without a rating keeps the ordinary button
    const plain = screen.getAllByRole('button', { name: 'Rate' })
    expect(plain).toHaveLength(1)
    expect(plain[0]).not.toHaveClass('opacity-50')
  })

  it('stays clickable, so the rating can be changed', async () => {
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/ranking?only=reactions' ? { reactions: { '1': '+' } } : { recent: null }),
    })) as unknown as typeof fetch
    render(<OverviewPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Rate Pax again' }))
    expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument()
  })
})

describe('OverviewPage running games', () => {
  it('counts the games running now from the server\'s copy, not from this browser', async () => {
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/games/snapshot'
        ? { games: [{ id: 'bga:9', platform: 'bga', gameName: 'Pax', gameUrl: 'https://x/9', lastMoveAt: new Date().toISOString(), players: [] }], fetchedAt: new Date().toISOString() }
        : { recent: null }),
    })) as unknown as typeof fetch
    localStorage.setItem('games-cache', JSON.stringify({ data: { games: [], errors: [], fetchedAt: '' }, cachedAt: new Date().toISOString() }))
    render(<OverviewPage />)
    expect(await screen.findAllByText(/1 running/)).not.toHaveLength(0)
  })
})
