import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GamesPage from '@/app/games/page'
import { GameTagsProvider } from '@/components/GameTagsProvider'
import { FinishedGame } from '@/lib/types'

let currentFinishedGames: FinishedGame[] = []
jest.mock('@/hooks/useFinishedGamesData', () => ({
  useFinishedGamesData: () => ({ data: { games: currentFinishedGames, errors: [], fetchedAt: new Date().toISOString() }, isLoading: false, lastError: null, platformStatuses: {}, refresh: jest.fn() }),
  readFinishedGamesCache: () => null,
}))

const fg = (id: string, platform: FinishedGame['platform'], gameName: string): FinishedGame => ({
  id, platform, gameName, completedAt: new Date('2026-06-01T00:00:00Z'), completedAgo: '1 day ago', gameUrl: `https://example.com/${id}`,
})

function mockFetch(opts: { backlogItems?: unknown[]; tagsByPlatform?: unknown } = {}) {
  const { backlogItems = [], tagsByPlatform = {} } = opts
  global.fetch = jest.fn(async (url: string) => {
    if (url === '/api/backlog') return { ok: true, json: async () => ({ items: backlogItems }) }
    if (url === '/api/backlog/bga-plays') return { ok: true, json: async () => ({ totals: [] }) }
    if (url === '/api/game-tags') return { ok: true, json: async () => ({ byPlatform: tagsByPlatform }) }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
}

beforeEach(() => { currentFinishedGames = [] })

function renderPage() {
  render(<GameTagsProvider><GamesPage /></GameTagsProvider>)
}

describe('GamesPage', () => {
  it('lists every played title', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project'), fg('2', 'yucata', 'Navegador')]
    mockFetch()
    renderPage()
    expect(await screen.findByText('Gaia Project')).toBeInTheDocument()
    expect(await screen.findByText('Navegador')).toBeInTheDocument()
  })

  // The name is the way to the game's details (its history page), not a 🕘 beside it
  it('opens the game\'s details from its name, with no separate history icon', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project')]
    mockFetch()
    renderPage()
    const link = await screen.findByRole('link', { name: 'Gaia Project' })
    expect(link).toHaveAttribute('href', '/history/game?platform=bga&name=Gaia+Project')
    expect(screen.queryByText('🕘')).toBeNull()
  })

  it('includes a backlog-only title that has never actually been played', async () => {
    mockFetch({ backlogItems: [{ id: 'bga:learntome', platform: 'bga', gameName: 'Learn To Me', playUrl: 'https://x', addedAt: '', list: 'learn' }] })
    renderPage()
    expect(await screen.findByText('Learn To Me')).toBeInTheDocument()
  })

  it('has the backlog list buttons on each row, showing which lists a title is already on', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project')]
    mockFetch({ backlogItems: [{ id: 'bga:gaiaproject', platform: 'bga', gameName: 'Gaia Project', playUrl: 'https://x', addedAt: '', lists: ['favorite'] }] })
    renderPage()
    expect(await screen.findByRole('button', { name: 'Remove Gaia Project from Favorite' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Add Gaia Project to Next to play' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('adds a title to a list from its row', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project')]
    mockFetch()
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Add Gaia Project to Next to play' }))
    const post = (global.fetch as jest.Mock).mock.calls.find(([url, init]) => url === '/api/backlog' && init?.method === 'POST')
    expect(post).toBeDefined()
    expect(JSON.parse(post[1].body)).toMatchObject({ platform: 'bga', gameName: 'Gaia Project', list: 'play' })
  })

  it('shows each ranked title\'s tier as a badge and filters by tier', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project'), fg('2', 'yucata', 'Navegador')]
    mockFetch()
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking') return { ok: true, json: async () => ({ tiers: { 'bga:gaia project': 'top', 'yucata:navegador': 'okay' }, duels: [] }) }
      return base(url, init)
    }) as unknown as typeof fetch
    renderPage()
    expect(await screen.findByText('Gaia Project')).toBeInTheDocument()
    expect(await screen.findByText('Top')).toBeInTheDocument()
    expect(screen.getByText('Okay', { selector: 'span' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Okay' }))
    expect(screen.queryByText('Gaia Project')).toBeNull()
    expect(screen.getByText('Navegador')).toBeInTheDocument()
  })

  it('filters by a search term', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project'), fg('2', 'yucata', 'Navegador')]
    mockFetch()
    renderPage()
    await screen.findByText('Gaia Project')
    await userEvent.type(screen.getByPlaceholderText(/Filter \d+ games/), 'gaia')
    expect(screen.getByText('Gaia Project')).toBeInTheDocument()
    expect(screen.queryByText('Navegador')).toBeNull()
  })

  it('filters to untagged titles only', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project'), fg('2', 'yucata', 'Navegador')]
    mockFetch({ tagsByPlatform: { bga: { 'gaia project': { tags: ['heavy'], gameName: 'Gaia Project' } } } })
    renderPage()
    await screen.findByText('Gaia Project')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Untagged only' }))
    expect(screen.queryByText('Gaia Project')).toBeNull()
    expect(screen.getByText('Navegador')).toBeInTheDocument()
  })

  it('sorts by play count', async () => {
    currentFinishedGames = [
      fg('1', 'bga', 'Navegador'),
      fg('2', 'bga', 'Gaia Project'),
      fg('3', 'bga', 'Gaia Project'),
    ]
    mockFetch()
    renderPage()
    await screen.findByText('Gaia Project')

    await userEvent.click(screen.getByRole('button', { name: 'Most played' }))
    let items = screen.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Gaia Project')
    expect(items[1]).toHaveTextContent('Navegador')

    await userEvent.click(screen.getByRole('button', { name: 'Least played' }))
    items = screen.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Navegador')
    expect(items[1]).toHaveTextContent('Gaia Project')
  })

  it('edits a title\'s tags in place', async () => {
    currentFinishedGames = [fg('1', 'bga', 'Gaia Project')]
    mockFetch()
    renderPage()
    await screen.findByText('Gaia Project')
    await userEvent.type(screen.getByLabelText('Add a new tag'), 'heavy{Enter}')
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/game-tags', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ platform: 'bga', gameName: 'Gaia Project', tags: ['heavy'] }),
    })))
  })
})

describe('GamesPage sorted by Score', () => {
  // Alpha beats everyone, Zulu loses to everyone, M1..M3 are level: three places in one tier
  const names = ['Alpha', 'M1', 'M2', 'M3', 'Zulu']
  const key = (n: string) => `bga:${n.toLowerCase()}`
  const duels: { a: string; b: string; winner: string }[] = []
  for (let r = 0; r < 6; r++) for (const n of names.slice(1)) duels.push({ a: key('Alpha'), b: key(n), winner: key('Alpha') })
  for (let r = 0; r < 6; r++) for (const n of names.slice(0, -1)) duels.push({ a: key(n), b: key('Zulu'), winner: key(n) })
  for (let r = 0; r < 2; r++) for (const [x, y] of [['M1', 'M2'], ['M1', 'M3'], ['M2', 'M3']]) { duels.push({ a: key(x), b: key(y), winner: key(x) }); duels.push({ a: key(y), b: key(x), winner: key(y) }) }
  const tiers = Object.fromEntries(names.map(n => [key(n), 'great']))

  beforeEach(() => {
    currentFinishedGames = names.map((n, i) => fg(String(i), 'bga', n))
    mockFetch()
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking') return { ok: true, json: async () => ({ tiers, duels, dismissed: {} }) }
      return base(url, init)
    }) as unknown as typeof fetch
  })

  it('groups the games by place, as the Rank tab does, each with a header', async () => {
    renderPage()
    await screen.findByText('Alpha')
    await userEvent.click(screen.getByRole('button', { name: 'Score' }))
    const headers = await screen.findAllByTestId('games-place')
    expect(headers.map(h => h.textContent)).toEqual([
      expect.stringMatching(/Great.*Place 1 of 3.*rank #1.*★ 10\.0/),
      expect.stringMatching(/Great.*Place 2 of 3.*3 games, ranks ≈ #2–#4/),
      expect.stringMatching(/Great.*Place 3 of 3.*rank #5.*★ 1\.0/),
    ])
  })

  it('lists the games of one place together, alphabetically, whatever order they were played in', async () => {
    renderPage()
    await screen.findByText('Alpha')
    await userEvent.click(screen.getByRole('button', { name: 'Score' }))
    await screen.findAllByTestId('games-place')
    const text = Array.from(document.querySelectorAll('ul > li')).map(li => li.textContent ?? '')
    const order = text.map(t => /Alpha|M1|M2|M3|Zulu/.exec(t)?.[0]).filter((n, i) => n && !/Place \d of/.test(text[i]))
    expect(order).toEqual(['Alpha', 'M1', 'M2', 'M3', 'Zulu'])
  })

  it('puts games with no rating last, under their own header', async () => {
    currentFinishedGames = [...currentFinishedGames, fg('9', 'yucata', 'Navegador')]
    renderPage()
    await screen.findByText('Navegador')
    await userEvent.click(screen.getByRole('button', { name: 'Score' }))
    const headers = await screen.findAllByTestId('games-place')
    expect(headers[headers.length - 1]).toHaveTextContent('Not ranked')
  })

  it('shows no headers under the other sorts', async () => {
    renderPage()
    await screen.findByText('Alpha')
    expect(screen.queryAllByTestId('games-place')).toHaveLength(0)
  })
})
