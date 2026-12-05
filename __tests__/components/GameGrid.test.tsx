import React from 'react'
import { render, screen, within, act, waitFor, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GameGrid from '@/components/GameGrid'
import { GamesApiResponse, DEFAULT_PREFS, PLATFORM_URLS, Game, UserPrefs } from '@/lib/types'
import { backlogId } from '@/lib/backlog/list'
import { resetFinishedSnapshotCache } from '@/hooks/useFinishedSnapshot'
import { resetActiveSnapshotCache } from '@/hooks/useActiveSnapshot'
import { resetNextGameNotesCache } from '@/hooks/useNextGameNotes'

beforeEach(() => {
  // notes and backlog load on mount
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items: [] }) })) as unknown as typeof fetch
})

function makeGame(platform: Game['platform'], id: string): Game {
  return {
    id: `${platform}:${id}`,
    platform,
    gameName: 'Test Game',
    myTurn: true,
    lastMoveAt: new Date(),
    lastMoveAgo: '1h ago',
    urgent: false,
    gameUrl: `https://example.com/game/${id}`,
    platformUrl: PLATFORM_URLS[platform],
    players: [],
  }
}

const defaultGridProps = {
  prefs: DEFAULT_PREFS,
  onPrefsChange: () => {},
  dismissed: new Set<string>(),
  onRefresh: () => {},
  isRefreshing: false,
  lastError: null,
  cachedAt: null,
  onOpen: () => {},
  notes: {},
  onSaveNote: () => {},
}

function renderGrid(games: Game[] = [], errors: GamesApiResponse['errors'] = [], prefs: UserPrefs = DEFAULT_PREFS) {
  const data: GamesApiResponse = { games, errors, fetchedAt: new Date().toISOString() }
  render(<GameGrid {...defaultGridProps} prefs={prefs} data={data} />)
}

describe('GameGrid header navigation', () => {
  it('renders History navigation link', () => {
    renderGrid([makeGame('bga', '1')])
    const historyLink = screen.getByRole('link', { name: /^history$/i })
    expect(historyLink).toHaveAttribute('href', '/overview')
  })
})

describe('GameGrid today counter', () => {
  it("shows the today count outside the sm-only span, so it isn't hidden on a phone", () => {
    renderGrid([{ ...makeGame('bga', '1'), moveCountToday: 110 }])
    const nav = within(screen.getByRole('navigation'))
    const today = nav.getByText(/🔥/)
    expect(today.closest('.hidden')).toBeNull()
  })

  it('shows nothing in the header when no moves have landed today', () => {
    renderGrid([makeGame('bga', '1')])
    const nav = within(screen.getByRole('navigation'))
    expect(nav.queryByText(/🔥/)).toBeNull()
  })

  it('opens a popup with every game that moved today, busiest first, when clicked', async () => {
    renderGrid([
      { ...makeGame('bga', '1'), gameName: 'Quiet Game', moveCountToday: 2 },
      { ...makeGame('yucata', '2'), gameName: 'Busy Game', moveCountToday: 9 },
    ])
    const nav = within(screen.getByRole('navigation'))
    await userEvent.click(nav.getByText(/🔥/))
    const names = screen.getAllByText(/Game$/).map(el => el.textContent)
    expect(names.indexOf('Busy Game')).toBeLessThan(names.indexOf('Quiet Game'))
  })
})

describe('GameGrid platform filter', () => {
  it('shows a filter chip per platform, including ones that errored, once each', () => {
    const data: GamesApiResponse = {
      games: [makeGame('bga', '1'), makeGame('bga', '2'), makeGame('yucata', '3')],
      errors: [{ platform: 'bga', error: 'partial' }, { platform: 'rally', error: 'timeout' }],
      fetchedAt: new Date().toISOString(),
    }
    render(<GameGrid {...defaultGridProps} data={data} />)
    expect(screen.getAllByRole('button', { name: /^BGA \(2\)/ })).toHaveLength(1)
    expect(screen.getByRole('button', { name: /^Yucata \(1\)/ })).toBeInTheDocument()
    // short labels on the chips, the full name on hover
    expect(screen.getByRole('button', { name: /^Rally \(0\)/ })).toHaveAttribute('title', 'Hide Rally the Troops')
  })

  it('hides just that platform when its chip is clicked — everything starts shown', async () => {
    const onPrefsChange = jest.fn()
    const data: GamesApiResponse = { games: [makeGame('bga', '1'), makeGame('yucata', '2')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} onPrefsChange={onPrefsChange} data={data} />)
    await userEvent.click(screen.getByRole('button', { name: /^Yucata/ }))
    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ filter: expect.objectContaining({ platforms: ['bga'] }) }))
    // and saved to the server, not just local state — otherwise it reverts on the next load
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ filter: { ...DEFAULT_PREFS.filter, platforms: ['bga'] } }),
    }))
  })

  it('each chip also offers a link to open the platform site itself, separate from the filter toggle', () => {
    const data: GamesApiResponse = { games: [makeGame('bga', '1'), makeGame('yucata', '2')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} data={data} />)
    expect(screen.getByRole('link', { name: /Open BGA/ })).toHaveAttribute('href', PLATFORM_URLS.bga)
    expect(screen.getByRole('link', { name: /Open Yucata/ })).toHaveAttribute('href', PLATFORM_URLS.yucata)
  })

  it('collapses back to "show all" once the last hidden platform is shown again', async () => {
    const onPrefsChange = jest.fn()
    const prefs: UserPrefs = { ...DEFAULT_PREFS, filter: { ...DEFAULT_PREFS.filter, platforms: ['bga'] } } // yucata hidden
    const data: GamesApiResponse = { games: [makeGame('bga', '1'), makeGame('yucata', '2')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} prefs={prefs} onPrefsChange={onPrefsChange} data={data} />)
    await userEvent.click(screen.getByRole('button', { name: /^Yucata/ }))
    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ filter: expect.objectContaining({ platforms: [] }) }))
  })
})

describe('GameGrid sections', () => {
  const waiting = (id: string, daysAgo: number, name = `Waiting ${id}`): Game => ({
    ...makeGame('bga', id),
    gameName: name,
    myTurn: false,
    lastMoveAt: new Date(Date.now() - daysAgo * 86_400_000),
  })

  it('offers the first your-turn game as "Next"', () => {
    const urgent = { ...makeGame('bga', '9'), gameName: 'Urgent One', deadlineAt: new Date(Date.now() + 3600_000).toISOString() }
    renderGrid([makeGame('bga', '1'), urgent])
    // a link, so middle-click opens it in a new tab
    expect(screen.getByRole('link', { name: /Next: Urgent One/ })).toHaveAttribute('href', 'https://example.com/game/9')
  })

  it('says all caught up when nothing is waiting for me', () => {
    renderGrid([waiting('1', 1)])
    expect(screen.getByText(/All caught up/)).toBeInTheDocument()
  })

  it('shows only slow-opponent waiting games until expanded', async () => {
    renderGrid([waiting('1', 1, 'Recent'), waiting('2', 9, 'Stalled')])
    expect(screen.getByText('Stalled')).toBeInTheDocument()
    expect(screen.queryByText('Recent')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Show 1 more/ }))
    expect(screen.getByText('Recent')).toBeInTheDocument()
  })

  it('hides the your-turn section when filtered to waiting', () => {
    const prefs: UserPrefs = { ...DEFAULT_PREFS, filter: { turnStatus: 'waiting', platforms: [] } }
    render(<GameGrid {...defaultGridProps} prefs={prefs} data={{ games: [makeGame('bga', '1')], errors: [], fetchedAt: '' }} />)
    expect(screen.queryByText(/Your turn ·/)).toBeNull()
  })
})

describe('GameGrid priority layout', () => {
  const waiting = (id: string, daysAgo: number, name = `Waiting ${id}`): Game => ({
    ...makeGame('bga', id),
    gameName: name,
    myTurn: false,
    lastMoveAt: new Date(Date.now() - daysAgo * 86_400_000),
  })
  const priorityPrefs: UserPrefs = { ...DEFAULT_PREFS, yourTurnLayout: 'priority' }

  it('continues the same numbering into waiting games, instead of a separate section', () => {
    renderGrid(
      [makeGame('bga', '1'), makeGame('bga', '2'), { ...waiting('3', 9, 'Stalled'), players: ['Opponent'] }],
      [],
      priorityPrefs
    )
    expect(screen.queryByText(/Waiting for others ·/)).toBeNull()
    expect(screen.getByText(/Everything else/)).toBeInTheDocument()
    // jsdom's matchMedia always reports "no match" (see jest.setup.ts), so
    // the strip shows exactly one card and everything else — including the
    // second your-turn game — lands in the dense grid, ranked 2 and 3.
    expect(screen.getByLabelText('#2')).toBeInTheDocument()
    expect(screen.getByLabelText('#3')).toBeInTheDocument()
    expect(screen.getByText('Stalled')).toBeInTheDocument()
    expect(screen.getByText(/waiting for/)).toBeInTheDocument()
  })

  it('puts an opened game last of all, after waiting games', () => {
    const a = { ...makeGame('bga', '1'), gameName: 'Active' }
    const b = { ...makeGame('bga', '2'), gameName: 'Just Opened' }
    const c = { ...waiting('3', 9, 'Stalled'), players: ['Opponent'] }
    render(<GameGrid {...defaultGridProps} prefs={priorityPrefs} dismissed={new Set(['bga:2'])} data={{ games: [a, b, c], errors: [], fetchedAt: '' }} />)
    // #1 is the top strip (Active); #2 is Stalled (waiting); #3 is Just
    // Opened, last of all — not grouped with the still-active overflow,
    // since where it lands next (my turn again, or waiting) isn't known yet.
    expect(screen.getByLabelText('#2').closest('div')).toHaveTextContent('Stalled')
    expect(screen.getByLabelText('#3').closest('div')).toHaveTextContent('Just Opened')
  })

  it('keeps the classic two-section layout when yourTurnLayout is unset', () => {
    renderGrid([makeGame('bga', '1'), makeGame('bga', '2'), waiting('3', 9, 'Stalled')])
    expect(screen.queryByText(/Everything else/)).toBeNull()
    expect(screen.getByText(/Waiting for others ·/)).toBeInTheDocument()
  })
})

describe('GameGrid refresh interval', () => {
  it('saves the chosen interval to prefs and the server, not just the hook state', async () => {
    const onPrefsChange = jest.fn()
    const data: GamesApiResponse = { games: [makeGame('bga', '1')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} onPrefsChange={onPrefsChange} data={data} />)

    await userEvent.selectOptions(screen.getByRole('combobox', { name: /auto-refresh interval/i }), '60')

    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ refreshIntervalSeconds: 60 }))
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ refreshIntervalSeconds: 60 }),
    }))
  })

  it('starts from the saved prefs value instead of always defaulting to Off', () => {
    const prefs: UserPrefs = { ...DEFAULT_PREFS, refreshIntervalSeconds: 300 }
    const data: GamesApiResponse = { games: [makeGame('bga', '1')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} prefs={prefs} data={data} />)

    expect(screen.getByRole('combobox', { name: /auto-refresh interval/i })).toHaveValue('300')
  })
})

describe('GameGrid priority cycle', () => {
  it('pins the game on the first click, saving both arrays together', async () => {
    const onPrefsChange = jest.fn()
    const data: GamesApiResponse = { games: [makeGame('bga', '1')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} onPrefsChange={onPrefsChange} data={data} />)

    await userEvent.click(screen.getByRole('button', { name: /pin to the top/i }))

    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ pins: ['bga:1'], sunk: [] }))
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ pins: ['bga:1'], sunk: [] }),
    }))
  })

  it('moves a pinned game straight to sunk on the next click — unpinning and sinking in one update', async () => {
    const onPrefsChange = jest.fn()
    const prefs: UserPrefs = { ...DEFAULT_PREFS, pins: ['bga:1'] }
    const data: GamesApiResponse = { games: [makeGame('bga', '1')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} prefs={prefs} onPrefsChange={onPrefsChange} data={data} />)

    await userEvent.click(screen.getByRole('button', { name: /pinned.*sink/i }))

    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ pins: [], sunk: ['bga:1'] }))
  })

  it('clears a sunk game back to neutral on the next click', async () => {
    const onPrefsChange = jest.fn()
    const prefs: UserPrefs = { ...DEFAULT_PREFS, sunk: ['bga:1'] }
    const data: GamesApiResponse = { games: [makeGame('bga', '1')], errors: [], fetchedAt: new Date().toISOString() }
    render(<GameGrid {...defaultGridProps} prefs={prefs} onPrefsChange={onPrefsChange} data={data} />)

    await userEvent.click(screen.getByRole('button', { name: /sunk.*clear/i }))

    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ pins: [], sunk: [] }))
  })
})

describe('GameGrid backlog suggestion', () => {
  it('suggests the top "Next to play" game not already running', async () => {
    const items = [
      { id: 'bga:testgame', platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', list: 'play' },
      { id: 'bga:learnme', platform: 'bga', gameName: 'Learn Me', playUrl: 'https://x/2', addedAt: '', list: 'learn' },
      { id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' },
    ]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    expect(await screen.findByText('Navegador')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Play /i })).toHaveAttribute('href', 'https://x/3')
  })

  it('does not suggest a game whose platform failed to fetch this round', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')], [{ platform: 'yucata', error: 'timed out' }])
    await screen.findByText('Test Game')
    expect(screen.queryByText('Navegador')).toBeNull()
  })

  it('does not suggest a game whose platform is turned off in Settings', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')], [], { ...DEFAULT_PREFS, disabledPlatforms: ['yucata'] })
    await screen.findByText('Test Game')
    expect(screen.queryByText('Navegador')).toBeNull()
  })

  it('removes the suggested game from the backlog once it\'s been set up', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    expect(await screen.findByText('Navegador')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Remove Navegador from backlog/i }))

    expect(global.fetch).toHaveBeenCalledWith('/api/backlog', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ op: 'remove', id: 'yucata:navegador' }),
    }))
  })
})

describe('GameGrid capacity verdict', () => {
  it('leads the backlog suggestion with the verdict, visible on a phone too', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1'), makeGame('bga', '2')], [], { ...DEFAULT_PREFS, maxGames: 5 })
    expect(await screen.findByText('Navegador')).toBeInTheDocument()
    const verdict = screen.getByText('2/5 games · room for 3')
    expect(verdict.closest('.hidden')).toBeNull()
    expect(screen.queryByText(/Next from your backlog/)).toBeNull()
    // The verdict sits on its own line above the suggestion row, so it never
    // squeezes the game's name; the row starts with a short "Next:" label
    const verdictLine = screen.getByTestId('suggestion-verdict')
    expect(verdictLine).toHaveTextContent(/^2\/5 games · room for 3$/)
    const row = screen.getByTestId('suggestion-row')
    expect(verdictLine.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.contains(verdictLine)).toBe(false)
    const next = within(row).getByText('Next:')
    expect(next.closest('.hidden')).toBeNull()
    expect(within(row).getByText('Navegador')).toHaveClass('min-w-0', 'truncate')
    expect(within(row).getByRole('link', { name: /Play/ })).toBeInTheDocument()
  })

  it('links "Set a limit" in the backlog row when no limit is set', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1'), makeGame('bga', '2')])
    expect(await screen.findByText('Navegador')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set a limit' })).toHaveAttribute('href', '/pace')
    expect(screen.getByTestId('suggestion-verdict')).toHaveTextContent(/^2 games running · Set a limit$/)
    expect(within(screen.getByTestId('suggestion-row')).getByText('Next:')).toBeInTheDocument()
  })

  it('shows the verdict as its own strip when there is no backlog suggestion', async () => {
    renderGrid([makeGame('bga', '1'), makeGame('bga', '2')], [], { ...DEFAULT_PREFS, maxGames: 2 })
    expect(await screen.findByText('Full (2/2)')).toBeInTheDocument()
  })

  it('counts an errored platform as a lower bound', async () => {
    renderGrid([makeGame('bga', '1')], [{ platform: 'yucata', error: 'timed out' }], { ...DEFAULT_PREFS, maxGames: 3 })
    expect(await screen.findByText('≥1/3 games · room for up to 2')).toBeInTheDocument()
  })

  it('does not treat a platform turned off in Settings as a lower bound', async () => {
    renderGrid([makeGame('bga', '1')], [], { ...DEFAULT_PREFS, maxGames: 3, disabledPlatforms: ['yucata'] })
    expect(await screen.findByText('1/3 games · room for 2')).toBeInTheDocument()
  })

  it('offers a link to set a limit when none is set', async () => {
    renderGrid([makeGame('bga', '1'), makeGame('bga', '2')])
    expect(await screen.findByText(/2 games running/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set a limit' })).toHaveAttribute('href', '/pace')
  })
})

describe('GameGrid favorite suggestions', () => {
  it('suggests a favorite with no active game, alongside the backlog suggestion', async () => {
    const items = [
      { id: 'bga:gaia', platform: 'bga', gameName: 'Gaia Project', playUrl: 'https://x/1', addedAt: '', list: 'favorite' },
      { id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' },
    ]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    expect(await screen.findByText('Gaia Project')).toBeInTheDocument()
    expect(screen.getByText('Navegador')).toBeInTheDocument()
  })

  it('does not suggest a favorite that already has an active game', async () => {
    // the id a backlog item really has, so it matches the running game
    const items = [{ id: backlogId('bga', 'Test Game'), platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', list: 'favorite' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    await screen.findAllByText('Test Game')
    // wait until the backlog has loaded, so the check below is not just "too early to show anything"
    await waitFor(() => expect((global.fetch as jest.Mock).mock.calls.some(c => c[0] === '/api/backlog')).toBe(true))
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(screen.queryByText('No game running in your favorite:')).toBeNull()
  })

  it('does not suggest a favorite whose platform failed to fetch this round', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/1', addedAt: '', list: 'favorite' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')], [{ platform: 'yucata', error: 'timed out' }])
    await screen.findByText('Test Game')
    expect(screen.queryByText('Navegador')).toBeNull()
  })

  it('does not suggest a favorite whose platform is turned off in Settings', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/1', addedAt: '', list: 'favorite' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')], [], { ...DEFAULT_PREFS, disabledPlatforms: ['yucata'] })
    await screen.findByText('Test Game')
    expect(screen.queryByText('Navegador')).toBeNull()
  })

  it('suggests every favorite missing an active game, not just one', async () => {
    const items = [
      { id: 'bga:gaia', platform: 'bga', gameName: 'Gaia Project', playUrl: 'https://x/1', addedAt: '', list: 'favorite' },
      { id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/2', addedAt: '', list: 'favorite' },
    ]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([])
    expect(await screen.findByText('Gaia Project')).toBeInTheDocument()
    expect(screen.getByText('Navegador')).toBeInTheDocument()
  })

  it('dismissing a favorite suggestion drops it from the backlog, since favorite was its only list', async () => {
    const items = [{ id: 'bga:gaia', platform: 'bga', gameName: 'Gaia Project', playUrl: 'https://x/1', addedAt: '', lists: ['favorite'] }]
    // The real server applies the same toggleList rule (drop the item once
    // its last list is toggled off); the POST response reflects that so the
    // optimistic client-side removal isn't immediately overwritten by a
    // stale mock response once the request "completes".
    global.fetch = jest.fn(async (_url, opts) => ({
      ok: true,
      json: async () => (opts?.method === 'POST' ? { items: [] } : { notes: {}, items }),
    })) as unknown as typeof fetch
    renderGrid([])
    expect(await screen.findByText('Gaia Project')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Remove Gaia Project from favorites/i }))

    expect(global.fetch).toHaveBeenCalledWith('/api/backlog', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ op: 'toggle', id: 'bga:gaia', list: 'favorite' }),
    }))
    expect(screen.queryByText('Gaia Project')).toBeNull()
  })

  describe('wildcard suggestion', () => {
    const backlogItems = ['Alpha', 'Beta', 'Gamma'].map(n => ({ id: `bga:${n.toLowerCase()}`, platform: 'bga', gameName: n, playUrl: `https://x/${n}`, addedAt: '', lists: ['play'] }))
    const finishedNames = ['One', 'Two', 'Three', 'Four', 'Five']
    // the server's copy of the finished games, answered by the snapshot endpoint
    let snapshot: unknown[] = []
    const seedFinished = () => {
      snapshot = finishedNames.map((n, i) => ({ id: `bga:${i}`, platform: 'bga', gameName: n, completedAt: new Date(Date.UTC(2026, 11, 1, 12 - i)).toISOString(), completedAgo: '', gameUrl: 'x' }))
    }
    const mockFetch = (tiers: Record<string, string>) => {
      global.fetch = jest.fn(async (url) => ({
        ok: true,
        json: async () => (url === '/api/ranking' ? { tiers, duels: [], dismissed: {} } : url === '/api/finished-games/snapshot' ? { games: snapshot } : { notes: {}, items: backlogItems }),
      })) as unknown as typeof fetch
    }
    const tiersOf = (list: string[]) => Object.fromEntries(finishedNames.map((n, i) => [`bga:${n.toLowerCase()}`, list[i]]))
    beforeEach(() => { localStorage.clear(); snapshot = []; resetFinishedSnapshotCache() })
    afterAll(() => localStorage.clear())

    it('shows after a run of top-tier games, and can be dismissed for the day', async () => {
      seedFinished()
      mockFetch(tiersOf(['top', 'top', 'great', 'top', 'great']))
      renderGrid([])
      expect(await screen.findByTestId('wildcard-suggestion')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: /Dismiss the wildcard/i }))
      expect(screen.queryByTestId('wildcard-suggestion')).toBeNull()
    })

    it('does not fetch the ranking again for hours after finding that nothing is due', async () => {
      seedFinished()
      mockFetch(tiersOf(['top', 'good', 'great', 'okay', 'great']))
      renderGrid([])
      await screen.findAllByText('Alpha')
      await waitFor(() => expect(localStorage.getItem('wildcard-checked')).toContain('"due":false'))
      cleanup()
      resetFinishedSnapshotCache()
      mockFetch(tiersOf(['top', 'good', 'great', 'okay', 'great']))
      renderGrid([])
      await screen.findAllByText('Alpha')
      await act(async () => { await new Promise(r => setTimeout(r, 0)) })
      const urls = (global.fetch as jest.Mock).mock.calls.map(c => c[0])
      expect(urls).not.toContain('/api/ranking')
      // (the history snapshot may still be asked for by the Invite buttons on the suggestion rows; it is one shared, cached request)
    })

    it('checks again once the hours have passed', async () => {
      seedFinished()
      localStorage.setItem('wildcard-checked', JSON.stringify({ at: Date.now() - 7 * 60 * 60 * 1000, due: false }))
      mockFetch(tiersOf(['top', 'top', 'great', 'top', 'great']))
      renderGrid([])
      expect(await screen.findByTestId('wildcard-suggestion')).toBeInTheDocument()
    })

    it('keeps looking while a wildcard is due, so the suggestion stays', async () => {
      seedFinished()
      localStorage.setItem('wildcard-checked', JSON.stringify({ at: Date.now() - 60_000, due: true }))
      mockFetch(tiersOf(['top', 'top', 'great', 'top', 'great']))
      renderGrid([])
      expect(await screen.findByTestId('wildcard-suggestion')).toBeInTheDocument()
    })

    it('stays hidden when it was dismissed today on another device', async () => {
      seedFinished()
      const today = new Date().toISOString().slice(0, 10)
      global.fetch = jest.fn(async (url) => ({
        ok: true,
        json: async () => (url === '/api/ranking' ? { tiers: tiersOf(['top', 'top', 'great', 'top', 'great']), duels: [], dismissed: {} }
          : url === '/api/finished-games/snapshot' ? { games: snapshot }
            : url === '/api/nudge-state' ? { handled: [], off: null, wildcardDismissed: today }
              : { notes: {}, items: backlogItems }),
      })) as unknown as typeof fetch
      renderGrid([])
      await waitFor(() => expect((global.fetch as jest.Mock).mock.calls.some(c => c[0] === '/api/nudge-state')).toBe(true))
      await act(async () => { await new Promise(r => setTimeout(r, 0)) })
      expect(screen.queryByTestId('wildcard-suggestion')).toBeNull()
    })

    it('tells the server when it is dismissed, so the other devices leave it alone too', async () => {
      seedFinished()
      mockFetch(tiersOf(['top', 'top', 'great', 'top', 'great']))
      renderGrid([])
      await screen.findByTestId('wildcard-suggestion')
      await userEvent.click(screen.getByRole('button', { name: /Dismiss the wildcard/i }))
      const post = (global.fetch as jest.Mock).mock.calls.find(c => c[0] === '/api/nudge-state' && c[1]?.method === 'POST')
      expect(JSON.parse(post![1].body)).toEqual({ action: 'wildcard', day: new Date().toISOString().slice(0, 10) })
    })

    it('stays away when the recent games were varied', async () => {
      seedFinished()
      mockFetch(tiersOf(['top', 'good', 'great', 'okay', 'great']))
      renderGrid([])
      expect(await screen.findAllByText('Alpha')).not.toHaveLength(0)
      expect(screen.queryByTestId('wildcard-suggestion')).toBeNull()
    })
  })

  it('dismissing a favorite suggestion leaves it in its other lists, if any', async () => {
    const items = [{ id: 'bga:gaia', platform: 'bga', gameName: 'Gaia Project', playUrl: 'https://x/1', addedAt: '', lists: ['favorite', 'play'] }]
    const afterToggle = [{ ...items[0], lists: ['play'] }]
    global.fetch = jest.fn(async (_url, opts) => ({
      ok: true,
      json: async () => (opts?.method === 'POST' ? { items: afterToggle } : { notes: {}, items }),
    })) as unknown as typeof fetch
    renderGrid([])
    // Shows twice at first: once as the favorite nudge, once as the
    // ordinary "Next to play" backlog suggestion
    expect(await screen.findAllByText('Gaia Project')).toHaveLength(2)

    await userEvent.click(screen.getByRole('button', { name: /Remove Gaia Project from favorites/i }))

    // Gone from the favorite-suggestion banner, but still around as the
    // ordinary "Next to play" backlog suggestion
    expect(screen.queryByText('No game running in your favorite:')).toBeNull()
    expect(screen.getByText('Gaia Project')).toBeInTheDocument()
  })
})

describe('GameGrid GM parallel-games target', () => {
  it('nudges to start another while under target, showing progress', async () => {
    const items = [{ id: backlogId('bga', 'Test Game'), platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', list: 'gm', parallelTarget: 3 }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    expect(await screen.findByText('GM · running 1 of 3:')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Start another/ })).toHaveAttribute('href', 'https://x/1')
  })

  it('shows no nudge once the target is met', async () => {
    const items = [{ id: backlogId('bga', 'Test Game'), platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', list: 'gm', parallelTarget: 2 }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1'), makeGame('bga', '2')])
    await screen.findAllByText('Test Game')
    // The games render synchronously from props, so the above resolves before
    // the backlog's own async load does — give it a tick to land too, or
    // this would pass vacuously regardless of whether the target logic works
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(screen.queryByText(/GM · running/)).toBeNull()
  })

  it('does not nudge for a target set outside the GM list', async () => {
    const items = [{ id: backlogId('bga', 'Test Game'), platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', list: 'play', parallelTarget: 3 }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    await screen.findByText('Test Game')
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(screen.queryByText(/GM · running/)).toBeNull()
  })

  it('does not nudge when the platform failed to fetch this round', async () => {
    const items = [{ id: backlogId('yucata', 'Navegador'), platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/1', addedAt: '', list: 'gm', parallelTarget: 3 }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')], [{ platform: 'yucata', error: 'timed out' }])
    expect(await screen.findByText('Test Game')).toBeInTheDocument()
    expect(screen.queryByText('Navegador')).toBeNull()
  })

  it('does not nudge when the platform is turned off in Settings', async () => {
    const items = [{ id: backlogId('yucata', 'Navegador'), platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/1', addedAt: '', list: 'gm', parallelTarget: 3 }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')], [], { ...DEFAULT_PREFS, disabledPlatforms: ['yucata'] })
    expect(await screen.findByText('Test Game')).toBeInTheDocument()
    expect(screen.queryByText('Navegador')).toBeNull()
  })

})

describe('GameGrid auto-removing a "Play" backlog item once its game is running', () => {
  it('toggles the Play list off, leaving any other list the item is in untouched', async () => {
    const items = [{ id: backlogId('bga', 'Test Game'), platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', lists: ['play', 'favorite'] }]
    const posts: unknown[] = []
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/backlog' && init?.method === 'POST') {
        posts.push(JSON.parse(init.body as string))
        return { ok: true, json: async () => ({ items }) } // unchanged response: the real server would drop "play", but this only has to prove the request was sent
      }
      return { ok: true, json: async () => ({ notes: {}, items }) }
    }) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    await screen.findByText('Test Game')
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(posts).toEqual([{ op: 'toggle', id: backlogId('bga', 'Test Game'), list: 'play' }])
  })

  it('never toggles the same item off twice, even if the server response still reports it as "play"', async () => {
    // A real server would drop "play" from the very next response — this
    // mock deliberately keeps echoing it unchanged, standing in for a toggle
    // whose own round trip just hasn't landed yet, to prove the effect
    // doesn't keep re-sending the same toggle every time it sees that
    const items = [{ id: backlogId('bga', 'Test Game'), platform: 'bga', gameName: 'Test Game', playUrl: 'https://x/1', addedAt: '', list: 'play' }]
    const posts: unknown[] = []
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/backlog' && init?.method === 'POST') posts.push(JSON.parse(init.body as string))
      return { ok: true, json: async () => ({ notes: {}, items }) }
    }) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    await screen.findByText('Test Game')
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(posts).toEqual([{ op: 'toggle', id: backlogId('bga', 'Test Game'), list: 'play' }])
  })

  it('does not touch a Favorite-only or GM-only item, which can expect a game already running', async () => {
    const items = [
      { id: backlogId('bga', 'Favorite Game'), platform: 'bga', gameName: 'Favorite Game', playUrl: 'https://x/1', addedAt: '', list: 'favorite' },
      { id: backlogId('bga', 'GM Game'), platform: 'bga', gameName: 'GM Game', playUrl: 'https://x/2', addedAt: '', list: 'gm', parallelTarget: 3 },
    ]
    const posts: unknown[] = []
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/backlog' && init?.method === 'POST') posts.push(JSON.parse(init.body as string))
      return { ok: true, json: async () => ({ notes: {}, items }) }
    }) as unknown as typeof fetch
    renderGrid([{ ...makeGame('bga', '1'), gameName: 'Favorite Game' }, { ...makeGame('bga', '2'), gameName: 'GM Game' }])
    await screen.findByText('Favorite Game')
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(posts).toEqual([])
  })
})

describe('GameGrid table labels', () => {
  it('offers a table-label editor on every game, not just GMed titles', async () => {
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/backlog' ? { items: [] } : url === '/api/table-labels' ? { labels: {} } : { notes: {} }),
    })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1'), makeGame('yucata', '2')])
    expect(await screen.findAllByRole('button', { name: /Add a table label/ })).toHaveLength(2)
  })
})

describe('GameGrid opened games', () => {
  it('keeps an opened game, dimmed, after the others; Next and the count skip it', () => {
    const a = { ...makeGame('bga', '1'), gameName: 'Opened One' }
    const b = { ...makeGame('bga', '2'), gameName: 'Still To Play' }
    render(<GameGrid {...defaultGridProps} dismissed={new Set(['bga:1'])} data={{ games: [a, b], errors: [], fetchedAt: '' }} />)
    expect(screen.getByText('Opened One')).toBeInTheDocument()
    expect(screen.getByText('opened')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Next: Still To Play/ })).toBeInTheDocument()
    expect(screen.getByText(/Your turn · 1/)).toBeInTheDocument()
    expect(document.title).toBe('(1) Board Games Dashboard')
  })
})

describe('GameGrid clear opened', () => {
  const data = () => ({ games: [{ ...makeGame('bga', '1'), gameName: 'Opened One' }, { ...makeGame('bga', '2'), gameName: 'Still To Play' }], errors: [], fetchedAt: '' })

  it('shows a Clear opened button on the Your turn line while games are opened, and calls back on click', async () => {
    const onClearOpened = jest.fn()
    render(<GameGrid {...defaultGridProps} onClearOpened={onClearOpened} dismissed={new Set(['bga:1'])} data={data()} />)
    await userEvent.click(screen.getByRole('button', { name: /Clear opened · 1/ }))
    expect(onClearOpened).toHaveBeenCalledTimes(1)
  })

  it('has no button when nothing is opened', () => {
    render(<GameGrid {...defaultGridProps} onClearOpened={jest.fn()} dismissed={new Set()} data={data()} />)
    expect(screen.queryByRole('button', { name: /Clear opened/ })).toBeNull()
  })
})

describe('GameGrid pending (waiting to start) games', () => {
  it('shows a pending game in its own section, separate from Your turn/Waiting for others', () => {
    const lobby = { ...makeGame('hansa', '1'), gameName: 'New Lobby', myTurn: false, pending: true, currentPlayer: '1 joined — waiting for players' }
    renderGrid([lobby])
    expect(screen.getByText(/Waiting to start · 1/)).toBeInTheDocument()
    expect(screen.getByText('New Lobby')).toBeInTheDocument()
    expect(screen.queryByText(/Waiting for others/)).toBeNull()
  })

  it('still shows a pending game under the My turn filter — it is nobody\'s turn yet, not something to hide there', () => {
    const lobby = { ...makeGame('bga', '1'), gameName: 'New Lobby', myTurn: false, pending: true, currentPlayer: '1 joined — waiting for players' }
    const prefs: UserPrefs = { ...DEFAULT_PREFS, filter: { turnStatus: 'my-turn', platforms: [] } }
    renderGrid([lobby], [], prefs)
    expect(screen.getByText(/Waiting to start · 1/)).toBeInTheDocument()
    expect(screen.getByText('New Lobby')).toBeInTheDocument()
  })

  it('does not dim or remove a pending game when its link is clicked — nothing to confirm or note', async () => {
    const lobby = { ...makeGame('hansa', '1'), gameName: 'New Lobby', myTurn: false, pending: true }
    function Wrapper() {
      const [dismissed, setDismissed] = React.useState(new Set<string>())
      return <GameGrid {...defaultGridProps} dismissed={dismissed} onOpen={id => setDismissed(new Set([id]))} data={{ games: [lobby], errors: [], fetchedAt: '' }} />
    }
    render(<Wrapper />)
    const link = screen.getByRole('link', { name: 'Open New Lobby' })
    link.addEventListener('click', e => e.preventDefault())
    await userEvent.click(link)
    expect(screen.getByText(/Waiting to start · 1/)).toBeInTheDocument()
    expect(screen.getByText('New Lobby')).toBeInTheDocument()
    expect(screen.queryByText('opened')).toBeNull()
  })
})

describe('GameGrid recently opened games', () => {
  it('keeps a game I opened in the collapsed Waiting list after my move', async () => {
    localStorage.clear()
    const mine = { ...makeGame('bga', '1'), gameName: 'Just Played' }
    const other = { ...makeGame('bga', '2'), gameName: 'Other Recent', myTurn: false }
    const { rerender } = render(<GameGrid {...defaultGridProps} data={{ games: [mine, other], errors: [], fetchedAt: '1' }} />)
    const link = screen.getByRole('link', { name: 'Open Just Played' })
    link.addEventListener('click', e => e.preventDefault())
    await userEvent.click(link)
    // the refresh after my move: it's the opponent's turn now
    rerender(<GameGrid {...defaultGridProps} data={{ games: [{ ...mine, myTurn: false }, other], errors: [], fetchedAt: '2' }} />)
    expect(screen.getByText('Just Played')).toBeInTheDocument()
    expect(screen.queryByText('Other Recent')).toBeNull()
  })
})

describe('GameGrid backlog suggestion with many games', () => {
  it('still shows the suggestion when many games are active', async () => {
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {}, items }) })) as unknown as typeof fetch
    renderGrid(Array.from({ length: 12 }, (_, i) => makeGame('bga', String(i))))
    expect(await screen.findByText('Navegador')).toBeInTheDocument()
  })
})

describe('GameGrid opened game after the move', () => {
  it('keeps an opened game with my games even once it is the opponent\'s turn', () => {
    const played = { ...makeGame('bga', '1'), gameName: 'Played', myTurn: false }
    render(<GameGrid {...defaultGridProps} dismissed={new Set(['bga:1'])} data={{ games: [played], errors: [], fetchedAt: '' }} />)
    expect(screen.getByText('opened')).toBeInTheDocument()
    expect(screen.queryByText(/Waiting for others/)).toBeNull()
  })
})

describe('GameGrid Next link', () => {
  it('keeps pointing at the shown game while the click is handled', async () => {
    const first = { ...makeGame('bga', '1'), gameName: 'First', lastMoveAt: new Date(Date.now() - 9 * 3600_000) }
    const second = { ...makeGame('bga', '2'), gameName: 'Second' }
    let hrefAtClick = ''
    function Wrapper() {
      const [dismissed, setDismissed] = React.useState(new Set<string>())
      return <GameGrid {...defaultGridProps} dismissed={dismissed} onOpen={id => setDismissed(new Set([id]))} data={{ games: [first, second], errors: [], fetchedAt: '' }} />
    }
    render(<Wrapper />)
    const link = screen.getByRole('link', { name: /Next: First/ })
    // In a real browser React re-renders (in a microtask) before the link is
    // followed; jsdom's synthetic click can't reproduce that timing, so this only
    // guards that the href is still the shown game's when the click is handled
    const onDocClick = (e: MouseEvent) => { hrefAtClick = (e.target as HTMLElement).closest('a')!.href; e.preventDefault() }
    document.addEventListener('click', onDocClick)
    await userEvent.click(link)
    document.removeEventListener('click', onDocClick)
    expect(hrefAtClick).toBe('https://example.com/game/1')
    expect(await screen.findByRole('link', { name: /Next: Second/ })).toBeInTheDocument()
  })

  it('opens the next game straight away even when it has a note', async () => {
    const data: GamesApiResponse = { games: [makeGame('bga', '1')], errors: [], fetchedAt: '' }
    render(<GameGrid {...defaultGridProps} notes={{ 'bga:1': 'go for trains' }} data={data} />)
    const link = screen.getByRole('link', { name: /Next:/ })
    let navigated = false
    link.addEventListener('click', e => { navigated = !e.defaultPrevented; e.preventDefault() })
    await userEvent.click(link)
    expect(navigated).toBe(true)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('GameGrid "for the next game" notes', () => {
  // The lines marked ➜ in the note of a running game are about its title: they show
  // under the suggestion that starts a new game of it
  it('shows what was written for the next game of a title under the suggestion for it', async () => {
    resetActiveSnapshotCache()
    resetNextGameNotesCache()
    const items = [{ id: 'yucata:navegador', platform: 'yucata', gameName: 'Navegador', playUrl: 'https://x/3', addedAt: '', list: 'play' }]
    const running = { ...makeGame('yucata', '77'), gameName: 'Navegador', lastMoveAt: new Date().toISOString() }
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/games/snapshot' ? { games: [running], fetchedAt: null }
        : url === '/api/notes' ? { notes: { 'yucata:77': '🎯 win\n➜ avoid the north coast' } }
        : { notes: {}, items }),
    })) as unknown as typeof fetch
    renderGrid([makeGame('bga', '1')])
    const notes = await screen.findByTestId('next-game-notes')
    expect(within(notes).getByText(/avoid the north coast/)).toBeInTheDocument()
    expect(within(screen.getByTestId('suggestion-row').parentElement as HTMLElement).getByTestId('next-game-notes')).toBe(notes)
  })
})
