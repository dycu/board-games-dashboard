import { render, screen, within, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GameGrid from '@/components/GameGrid'
import GameDetailPanel, { GameDetailPanelProps, stackDots } from '@/components/GameDetailPanel'
import NotePromptPopup from '@/components/NotePromptPopup'
import { OpponentsProvider } from '@/components/OpponentsProvider'
import { GamesApiResponse, DEFAULT_PREFS, PLATFORM_URLS, Game, Tournament } from '@/lib/types'

// The panel slides unless the viewer prefers reduced motion; most tests run with
// reduced motion on, so it opens and closes instantly, and the sliding tests turn it off.
function mockMedia({ reduced = true, sheet = false }: { reduced?: boolean; sheet?: boolean } = {}) {
  window.matchMedia = ((q: string) => ({
    matches: q.includes('prefers-reduced-motion') ? reduced : q.includes('max-width') ? sheet : false,
    media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

let playedGames: { platform: string; gameName: string; gameUrl: string; plays: number; playingNow: number; lastPlayedAt: Date | null }[] = []
let rankingBody: { tiers: Record<string, string>; duels: { a: string; b: string; winner: string | null }[] } = { tiers: {}, duels: [] }
jest.mock('@/hooks/usePlayedGames', () => ({ usePlayedGames: () => ({ games: playedGames, loading: false }) }))

beforeEach(() => {
  mockMedia()
  playedGames = []
  rankingBody = { tiers: {}, duels: [] }
  global.fetch = jest.fn(async (url: string) => {
    if (String(url) === '/api/ranking') return { ok: true, json: async () => rankingBody }
    if (String(url) === '/api/opponents') return { ok: true, json: async () => ({ byPlatform: { bga: { Tobcela: { tags: ['slow'], responseSamples: [] } }, yucata: { Zed: { tags: ['friend'], responseSamples: [] } } } }) }
    if (String(url).startsWith('/api/table-moves')) return { ok: true, json: async () => ({ days: { '2026-12-01': { me: 3, opponents: 2 }, '2026-12-02': { me: 1 } } }) }
    return { ok: true, json: async () => ({ notes: {}, items: [] }) }
  }) as unknown as typeof fetch
  localStorage.clear()
})

function makeGame(over: Partial<Game> = {}): Game {
  return {
    id: 'bga:1', platform: 'bga', gameName: 'Toy Battle', myTurn: true,
    lastMoveAt: new Date(), lastMoveAgo: '3h ago', urgent: false,
    gameUrl: 'https://boardgamearena.com/3/toybattle?table=1', platformUrl: PLATFORM_URLS.bga, players: ['Tobcela'],
    progress: { percent: 62, turnsSoFar: 23, estimatedTotalTurns: 37, sampleCount: 41, samples: [20, 25, 30, 33, 37, 40, 41, 44], sameSizeOnly: true, sameSizeSampleCount: 41, totalSampleCount: 60, etaSeconds: 90000 },
    ...over,
  }
}

function panelProps(over: Partial<GameDetailPanelProps> = {}): GameDetailPanelProps {
  return {
    game: makeGame(), onClose: jest.fn(), onOpen: jest.fn(), priority: null, onCyclePriority: jest.fn(),
    now: Date.now(), opponentSlowDays: 5, deadlineSoonHours: 24,
    backlogLists: [], onToggleBacklogList: jest.fn(), gameTags: [], allTags: [], onSaveTags: jest.fn(),
    ...over,
  }
}

describe('GameDetailPanel', () => {
  it('shows the game, its status, progress with the basis, players and the moves chart', async () => {
    render(<GameDetailPanel {...panelProps()} />)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Toy Battle' })).toBeInTheDocument()
    expect(within(dialog).getByText('Your turn')).toBeInTheDocument()
    expect(within(dialog).getByText('62%')).toBeInTheDocument()
    expect(within(dialog).getByText(/Turn 23 of an estimated 37/)).toBeInTheDocument()
    expect(within(dialog).getByText(/41 with the same player count/)).toBeInTheDocument()
    const chart = within(dialog).getByRole('img', { name: /Finished games of this type took/ })
    expect(chart.querySelectorAll('circle')).toHaveLength(8) // one dot per finished game
    expect(within(dialog).getByText('this game · 23')).toBeInTheDocument() // the marker says what it is
    expect(within(dialog).getByText(/Each dot is a finished game of this type \(8\)/)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Tobcela' })).toHaveAttribute('href', '/players?platform=bga&name=Tobcela')
    expect(await within(dialog).findByRole('img', { name: 'Moves per day, by player' })).toBeInTheDocument()
  })

  it('has the clock icon in the header, going to the title history page like the card does', () => {
    render(<GameDetailPanel {...panelProps({ game: makeGame({ gameKey: '7' }) })} />)
    const clock = screen.getAllByRole('link', { name: 'Your history of Toy Battle' })[0]
    expect(clock).toHaveTextContent('🕘')
    expect(clock).toHaveAttribute('href', expect.stringContaining('/history/game'))
    expect(clock.getAttribute('href')).toContain('Toy+Battle')
    expect(within(screen.getByRole('dialog')).getAllByRole('link', { name: 'Your history of Toy Battle' }).length).toBeGreaterThan(0)
  })

  it('opens the game with the same handler the card uses, on the game itself', async () => {
    const onOpen = jest.fn()
    render(<GameDetailPanel {...panelProps({ onOpen })} />)
    const open = screen.getByRole('link', { name: /Open game/ })
    expect(open).toHaveAttribute('href', 'https://boardgamearena.com/3/toybattle?table=1')
    expect(open).toHaveAttribute('target', '_self')
    open.addEventListener('click', e => e.preventDefault()) // jsdom can't navigate
    await userEvent.click(open)
    expect(onOpen).toHaveBeenCalled()
  })

  it('closes with the button, Escape, and a click on the backdrop', async () => {
    const onClose = jest.fn()
    const { container } = render(<GameDetailPanel {...panelProps({ onClose })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Close details' }))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(container.querySelector('[aria-hidden="true"].absolute') as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('says why there is no estimate when there is none', () => {
    render(<GameDetailPanel {...panelProps({ game: makeGame({ progress: undefined, progressError: 'HTTP 500' }) })} />)
    expect(screen.getByText(/Couldn't read this game's progress: HTTP 500/)).toBeInTheDocument()
  })

  it('shows the deadline of my turn, and that someone else is to move when it is not my turn', () => {
    const soon = new Date(Date.now() + 3 * 3600_000).toISOString()
    const { rerender } = render(<GameDetailPanel {...panelProps({ game: makeGame({ deadlineAt: soon }) })} />)
    expect(screen.getByText(/⏱/)).toBeInTheDocument()
    rerender(<GameDetailPanel {...panelProps({ game: makeGame({ myTurn: false, currentPlayer: 'Tobcela' }) })} />)
    expect(screen.getByText('Waiting for Tobcela')).toBeInTheDocument()
    expect(screen.queryByText(/⏱/)).toBeNull()
  })

  it('toggles a backlog list for the title', async () => {
    const onToggleBacklogList = jest.fn()
    render(<GameDetailPanel {...panelProps({ onToggleBacklogList })} />)
    await userEvent.click(screen.getByText('Backlog lists and tags'))
    await userEvent.click(screen.getByRole('button', { name: 'Add Toy Battle to Favorite' }))
    expect(onToggleBacklogList).toHaveBeenCalledWith('favorite')
  })

  it('says when no finished game of the title is cached', () => {
    render(<GameDetailPanel {...panelProps()} />)
    expect(screen.getByText(/No finished games of Toy Battle in the cached history yet/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Full history →' })).toHaveAttribute('href', expect.stringContaining('/history/game'))
  })
})

describe('GameGrid detail panel', () => {
  const data = (games: Game[]): GamesApiResponse => ({ games, errors: [], fetchedAt: new Date().toISOString() })
  const gridProps = {
    prefs: DEFAULT_PREFS, onPrefsChange: () => {}, dismissed: new Set<string>(), onRefresh: () => {}, isRefreshing: false,
    lastError: null, cachedAt: null, onOpen: () => {}, notes: {}, onSaveNote: () => {},
  }

  it('opens the panel from the game name and closes it again, leaving the card link to open the game', async () => {
    render(<GameGrid {...gridProps} data={data([makeGame()])} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('link', { name: 'Open Toy Battle' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Details of Toy Battle' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the panel open when Escape closes the note editor opened over it', async () => {
    const onSaveNote = jest.fn()
    render(<GameGrid {...gridProps} onSaveNote={onSaveNote} notes={{ 'bga:1': 'my plan' }} data={data([makeGame()])} />)
    await userEvent.click(screen.getByRole('button', { name: 'Details of Toy Battle' }))
    const panel = screen.getByTestId('game-detail')
    await userEvent.click(within(panel).getByText(/my plan/))
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
    expect(screen.getAllByRole('dialog')).toHaveLength(1) // the note editor is gone…
    expect(screen.getByTestId('game-detail')).toBeInTheDocument() // …the panel under it is not
  })

  it('closes by itself when the game disappears from the list', async () => {
    const game = makeGame()
    const { rerender } = render(<GameGrid {...gridProps} data={data([game])} />)
    await userEvent.click(screen.getByRole('button', { name: 'Details of Toy Battle' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    rerender(<GameGrid {...gridProps} data={data([])} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('GameDetailPanel extras', () => {
  it('shows every tag and backlog list as its own badge, not "first +N" behind a hover', () => {
    render(<GameDetailPanel {...panelProps({ gameTags: ['light', 'live', 'trains'], backlogLists: ['favorite', 'gm'] })} />)
    for (const t of ['light', 'live', 'trains']) expect(screen.getByText(`🏷 ${t}`)).toBeInTheDocument()
    expect(screen.getByText('🔖 Favorite')).toBeInTheDocument()
    expect(screen.getByText('🔖 GM')).toBeInTheDocument()
    expect(screen.queryByText(/\+2/)).toBeNull()
  })

  it('sums up the moves under the chart: who made them and how busy it gets', async () => {
    render(<GameDetailPanel {...panelProps()} />)
    // mocked days: 3 + 2 others on the first, 1 on the second -> 6 moves, you 4
    expect(await screen.findByText(/You made 4 \(67%\), others 2/)).toBeInTheDocument()
    expect(screen.getByText(/busiest was 12-01 with 5/)).toBeInTheDocument()
    expect(screen.getByText('6 so far')).toBeInTheDocument()
  })

  it('lists my other tables of the same title with their labels, and switches to one on click', async () => {
    const onSelectGame = jest.fn()
    const other = makeGame({ id: 'bga:2', players: ['Satoru'], myTurn: false, lastMoveAgo: '1h ago' })
    render(<GameDetailPanel {...panelProps({ siblings: [other], tableLabels: { 'bga:2': 'with Satoru' }, onSelectGame })} />)
    expect(screen.getByText('Other tables of Toy Battle')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /with Satoru/ }))
    expect(onSelectGame).toHaveBeenCalledWith('bga:2')
  })

  it('shows no other-tables section when there are none', () => {
    render(<GameDetailPanel {...panelProps({ siblings: [], onSelectGame: jest.fn() })} />)
    expect(screen.queryByText(/Other tables of/)).toBeNull()
  })

  it('shows the tournament with its progress, linking to the Tournaments tab', () => {
    const tournament: Tournament = {
      id: 'bga:632884', platform: 'bga', name: 'Décembre 2026 - Stage 1 - Group 2', status: 'progress', typeLabel: 'Round robin',
      stage: 1, progress: 0.53, encountersTotal: 14, encountersPlayed: 8, encountersWon: 3, tournamentUrl: 'https://boardgamearena.com/tournament?id=632884',
    }
    render(<GameDetailPanel {...panelProps({ tournament })} />)
    const link = screen.getByRole('link', { name: 'Décembre 2026 - Stage 1 - Group 2' })
    expect(link).toHaveAttribute('href', '/tournaments#bga:632884')
    expect(screen.getByText(/Round robin · 8 of 14 of my matches played · 53% through/)).toBeInTheDocument()
  })
})

describe('GameGrid detail panel with several tables', () => {
  const data = (games: Game[]): GamesApiResponse => ({ games, errors: [], fetchedAt: new Date().toISOString() })
  const gridProps = {
    prefs: DEFAULT_PREFS, onPrefsChange: () => {}, dismissed: new Set<string>(), onRefresh: () => {}, isRefreshing: false,
    lastError: null, cachedAt: null, onOpen: () => {}, notes: {}, onSaveNote: () => {},
  }

  it('offers the other table of the same title and switches the panel to it', async () => {
    const a = makeGame({ id: 'bga:1', players: ['Tobcela'] })
    const b = makeGame({ id: 'bga:2', players: ['Satoru'], myTurn: false })
    render(<GameGrid {...gridProps} data={data([a, b])} />)
    await userEvent.click(screen.getAllByRole('button', { name: 'Details of Toy Battle' })[0])
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Other tables of Toy Battle')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: /with Satoru/ }))
    // now showing the other table: its player is listed, the first table's is the sibling
    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Satoru' })).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /with Tobcela/ })).toBeInTheDocument()
  })
})

describe('GameDetailPanel rank score', () => {
  const played = (gameName: string) => ({ platform: 'bga', gameName, gameUrl: 'https://x', plays: 3, playingNow: 0, lastPlayedAt: null })

  it('shows the title\'s score and place from the Rank tab', async () => {
    playedGames = [played('Toy Battle'), played('Other Game'), played('Third Game')]
    rankingBody = {
      tiers: {},
      duels: [
        { a: 'bga:toy battle', b: 'bga:other game', winner: 'bga:toy battle' },
        { a: 'bga:other game', b: 'bga:third game', winner: 'bga:other game' },
        { a: 'bga:toy battle', b: 'bga:third game', winner: 'bga:toy battle' },
      ],
    }
    render(<GameDetailPanel {...panelProps()} />)
    const box = await screen.findByTestId('rank-score')
    expect(await within(box).findByText(/^★ \d+\.\d$/)).toBeInTheDocument()
    expect(within(box).getByText(/place 1 of \d+.* · 3 ranked$/)).toBeInTheDocument()
    expect(within(box).getByRole('link', { name: 'Rank tab →' })).toHaveAttribute('href', '/rank')
  })

  it('shows the tier of the title as a badge in the header and beside the score', async () => {
    playedGames = [played('Toy Battle'), played('Other Game')]
    rankingBody = { tiers: { 'bga:toy battle': 'great', 'bga:other game': 'okay' }, duels: [] }
    render(<GameDetailPanel {...panelProps()} />)
    const badges = await screen.findAllByTitle('Tier: Great')
    expect(badges).toHaveLength(2) // header, and next to the score
    expect(screen.queryByTitle('Tier: Okay')).toBeNull()
  })

  it('shows no tier badge for a title that has no tier', async () => {
    playedGames = [played('Toy Battle')]
    rankingBody = { tiers: {}, duels: [] }
    render(<GameDetailPanel {...panelProps()} />)
    await screen.findByTestId('rank-score')
    expect(screen.queryByTitle(/^Tier:/)).toBeNull()
  })

  it('says a played title is not ranked yet', async () => {
    playedGames = [played('Toy Battle')]
    render(<GameDetailPanel {...panelProps()} />)
    expect(await within(await screen.findByTestId('rank-score')).findByText('Not ranked yet')).toBeInTheDocument()
  })

  it('says a title with no finished game cannot be ranked yet', async () => {
    playedGames = [played('Something Else')]
    render(<GameDetailPanel {...panelProps()} />)
    expect(await within(await screen.findByTestId('rank-score')).findByText('Finish a game of it to rank it')).toBeInTheDocument()
  })
})

describe('GameDetailPanel players: tags', () => {
  it('shows each player\'s tags and lets you add one made for someone elsewhere, or remove one', async () => {
    render(<OpponentsProvider><GameDetailPanel {...panelProps()} /></OpponentsProvider>)
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findByTitle('Remove the "slow" tag')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByTitle('Add the "friend" tag')) // a tag used for a player on Yucata
    const post = (global.fetch as jest.Mock).mock.calls.find(([u, i]) => u === '/api/opponents' && i?.method === 'POST')
    expect(JSON.parse(post[1].body)).toEqual({ platform: 'bga', name: 'Tobcela', tags: ['slow', 'friend'] })
    await userEvent.click(within(dialog).getByTitle('Remove the "slow" tag'))
    const removal = (global.fetch as jest.Mock).mock.calls.filter(([u, i]) => u === '/api/opponents' && i?.method === 'POST').pop()
    expect(JSON.parse(removal[1].body).tags).toEqual(['friend'])
  })
})

describe('GameDetailPanel layering', () => {
  const z = (el: Element) => Number(/(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?=\s|$)/.exec(el.className)?.slice(1).find(Boolean))

  it('is above the collapsed note banner, which used to float over its header', () => {
    render(<NotePromptPopup game={makeGame()} onSave={jest.fn()} />)
    const banner = screen.getByRole('button', { name: /Note for Toy Battle/ }).closest('div[style]') as HTMLElement
    render(<GameDetailPanel {...panelProps()} />)
    expect(z(banner)).toBeGreaterThan(0)
    expect(z(screen.getByTestId('game-detail'))).toBeGreaterThan(z(banner))
  })

  it('is above the Active page\'s sticky toolbar (z-30), which sits where the banner is and used to hide it', () => {
    render(<NotePromptPopup game={makeGame()} onSave={jest.fn()} />)
    const banner = screen.getByRole('button', { name: /Note for Toy Battle/ }).closest('div[style]') as HTMLElement
    expect(z(banner)).toBeGreaterThan(30)
  })
})

describe('GameDetailPanel sliding', () => {
  const panel = () => screen.getByRole('dialog')
  const scrim = () => screen.getByTestId('game-detail').firstElementChild as HTMLElement

  // a touch as a bare event, since jsdom's TouchEvent won't take plain points
  function touch(el: Element, type: 'touchstart' | 'touchmove' | 'touchend', x: number, y: number) {
    const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { touches: unknown[]; changedTouches: unknown[] }
    const pt = { clientX: x, clientY: y }
    e.touches = type === 'touchend' ? [] : [pt]
    e.changedTouches = [pt]
    act(() => { el.dispatchEvent(e) })
  }
  const swipe = (el: Element, from: [number, number], to: [number, number]) => {
    touch(el, 'touchstart', ...from)
    // a first nudge along the dominant axis passes the slop and locks it
    const horizontal = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1])
    touch(el, 'touchmove', horizontal ? from[0] + Math.sign(to[0] - from[0]) * 12 : from[0], horizontal ? from[1] : from[1] + Math.sign(to[1] - from[1]) * 12)
    touch(el, 'touchmove', ...to)
    touch(el, 'touchend', ...to)
  }

  beforeEach(() => { jest.useFakeTimers() })
  afterEach(() => { jest.useRealTimers() })

  it('slides in from the right on a wide screen, and from the bottom on a phone', () => {
    mockMedia({ reduced: false })
    const { unmount } = render(<GameDetailPanel {...panelProps()} />)
    expect(panel().style.transform).toBe('translateX(100%)')
    act(() => { jest.advanceTimersByTime(50) })
    expect(panel().style.transform).toBe('translate(0, 0)')
    unmount()

    mockMedia({ reduced: false, sheet: true })
    render(<GameDetailPanel {...panelProps()} />)
    expect(panel().style.transform).toBe('translateY(100%)')
  })

  it('slides out before it closes, instead of vanishing', () => {
    mockMedia({ reduced: false })
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    act(() => { jest.advanceTimersByTime(50) })
    fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
    expect(onClose).not.toHaveBeenCalled()
    expect(panel().style.transform).toBe('translateX(100%)')
    act(() => { jest.advanceTimersByTime(200) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('stays slid out while it closes, and does not slide back in', () => {
    mockMedia({ reduced: false })
    render(<GameDetailPanel {...panelProps()} />)
    act(() => { jest.advanceTimersByTime(50) })
    fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
    for (let t = 0; t < 180; t += 20) {
      act(() => { jest.advanceTimersByTime(20) })
      expect(panel().style.transform).toBe('translateX(100%)')
    }
  })

  it('opens and closes instantly with reduced motion, with no sliding style at all', () => {
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    expect(panel().style.transform).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Close details' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes when the bottom sheet is dragged down far enough', () => {
    mockMedia({ reduced: false, sheet: true })
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    act(() => { jest.advanceTimersByTime(50) })
    swipe(panel(), [200, 100], [200, 300])
    act(() => { jest.advanceTimersByTime(200) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('follows the finger while dragging, fading the backdrop', () => {
    mockMedia({ reduced: false, sheet: true })
    render(<GameDetailPanel {...panelProps()} />)
    act(() => { jest.advanceTimersByTime(50) })
    touch(panel(), 'touchstart', 200, 100)
    touch(panel(), 'touchmove', 200, 120)
    touch(panel(), 'touchmove', 200, 200)
    expect(panel().style.transform).toBe('translate(0px, 100px)')
    expect(Number(scrim().style.opacity)).toBeLessThan(1)
  })

  it('springs back when the drag is too short', () => {
    mockMedia({ reduced: false, sheet: true })
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    act(() => { jest.advanceTimersByTime(50) })
    swipe(panel(), [200, 100], [200, 130])
    act(() => { jest.advanceTimersByTime(300) })
    expect(onClose).not.toHaveBeenCalled()
    expect(panel().style.transform).toBe('translate(0, 0)')
  })

  it('closes a side panel dragged to the right on a wider touchscreen', () => {
    mockMedia({ reduced: false, sheet: false })
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    act(() => { jest.advanceTimersByTime(50) })
    swipe(panel(), [100, 200], [300, 205])
    act(() => { jest.advanceTimersByTime(200) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('ignores a swipe in the wrong direction, so the sheet can still be scrolled', () => {
    mockMedia({ reduced: false, sheet: true })
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    act(() => { jest.advanceTimersByTime(50) })
    swipe(panel(), [200, 300], [200, 100]) // upwards
    act(() => { jest.advanceTimersByTime(300) })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('leaves a horizontal swipe inside the scrolling moves chart to the chart', () => {
    mockMedia({ reduced: false, sheet: false })
    const onClose = jest.fn()
    render(<GameDetailPanel {...panelProps({ onClose })} />)
    act(() => { jest.advanceTimersByTime(50) })
    const scroller = document.createElement('div')
    scroller.className = 'overflow-x-auto'
    panel().appendChild(scroller)
    swipe(scroller, [100, 200], [320, 200])
    act(() => { jest.advanceTimersByTime(300) })
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('stackDots', () => {
  it('stacks dots that sit too close together and leaves the rest on the bottom row', () => {
    expect(stackDots([0, 3, 6, 40, 41, 80], 9)).toEqual([0, 1, 2, 0, 1, 0])
  })

  it('reuses a lower row as soon as there is room again', () => {
    expect(stackDots([0, 2, 20], 9)).toEqual([0, 1, 0])
  })
})
