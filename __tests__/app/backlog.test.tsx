import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BacklogPage from '@/app/backlog/page'
import { GameTagsProvider } from '@/components/GameTagsProvider'
import { Achievement } from '@/lib/achievements/store'
import { FinishedGame } from '@/lib/types'

// Goals needs its own data (achievements, finished games for progress) the
// same way overview.test.tsx mocks these — keeps every test in this file
// off a real, unmocked /api/finished-games stream.
let currentAchievements: Achievement[] = []
let currentFinishedGames: FinishedGame[] = []
const removeAchievement = jest.fn()
jest.mock('@/hooks/useFinishedGamesData', () => ({
  useFinishedGamesData: () => ({ data: { games: currentFinishedGames, errors: [], fetchedAt: new Date().toISOString() }, isLoading: false, lastError: null, platformStatuses: {}, refresh: jest.fn() }),
  readFinishedGamesCache: () => null,
}))
jest.mock('@/hooks/useBgaPlayTotals', () => ({
  useBgaPlayTotals: () => null,
  totalsOf: () => [],
}))
jest.mock('@/hooks/useAchievements', () => ({
  useAchievements: () => ({ achievements: currentAchievements, error: null, create: jest.fn(), remove: removeAchievement, markAchieved: jest.fn(), reload: jest.fn() }),
}))

function mockFetch() {
  global.fetch = jest.fn(async (url: string) => {
    if (url === '/api/prefs') return { ok: true, json: async () => ({}) }
    if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
    if (url.startsWith('/api/game-search')) {
      return {
        ok: true,
        json: async () => ({
          results: [
            { platform: 'bga', matches: [{ name: 'Wingspan', url: 'https://boardgamearena.com/wingspan' }] },
            { platform: 'tabletapas', matches: [{ name: 'Indonesia', url: 'https://play.tabletapasgames.com/library/indonesia' }] },
          ],
          errors: [],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
}

beforeEach(() => {
  currentAchievements = []
  currentFinishedGames = []
  removeAchievement.mockClear()
})

const goal = (id: string, gameType: string, target: number, achievedAt?: string): Achievement =>
  ({ id, platform: null, gameType, metric: 'played', target, createdAt: new Date().toISOString(), ...(achievedAt && { achievedAt }) })

// "Goals" names both the new top-of-page tab and the pre-existing "Add
// games" card's own Goals tab (its game-picker) — same ambiguity as
// "Search" above, resolved the same way: wait for both to exist, then take
// the one that comes first in document order (the top-of-page tab).
async function findTopGoalsTab() {
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^Goals/ })).toHaveLength(2))
  return screen.getAllByRole('button', { name: /^Goals/ })[0]
}

describe('BacklogPage Goals tab', () => {
  beforeEach(() => mockFetch())

  it('shows the count of in-progress goals on the tab pill, not counting unlocked ones', async () => {
    currentAchievements = [goal('a', 'Wingspan', 10), goal('b', 'Pax', 5, '2026-01-01T00:00:00.000Z')]
    render(<BacklogPage />)
    expect(await findTopGoalsTab()).toHaveTextContent('1')
  })

  it('shows in-progress and unlocked goals when the tab is selected, instead of a backlog list', async () => {
    currentAchievements = [goal('a', 'Wingspan', 10), goal('b', 'Pax', 5, '2026-01-01T00:00:00.000Z')]
    render(<BacklogPage />)
    await userEvent.click(await findTopGoalsTab())

    expect(screen.getByText('In progress')).toBeInTheDocument()
    expect(screen.getByText(/Play 10 Wingspan/)).toBeInTheDocument()
    expect(screen.getByText('Unlocked')).toBeInTheDocument()
    expect(screen.getByText(/Play 5 Pax/)).toBeInTheDocument()
  })

  it('deletes a goal from the summary without needing the game-picker panel below', async () => {
    currentAchievements = [goal('a', 'Wingspan', 10)]
    render(<BacklogPage />)
    await userEvent.click(await findTopGoalsTab())

    await userEvent.click(screen.getByRole('button', { name: 'Delete goal' }))
    expect(removeAchievement).toHaveBeenCalledWith('a')
  })

  it('shows an empty state instead of a blank section when no goals are set', async () => {
    render(<BacklogPage />)
    await userEvent.click(await findTopGoalsTab())
    expect(screen.getByText(/No goals set yet/)).toBeInTheDocument()
  })
})

describe('BacklogPage search — TableTapas', () => {
  beforeEach(() => mockFetch())

  async function searchFor(text: string) {
    // Both panels are always mounted (the inactive one just CSS-hidden), so
    // "Search" names both the source-tab pill and the panel's own submit
    // button — the tab pill comes first in document order.
    await userEvent.click(screen.getAllByRole('button', { name: 'Search' })[0])
    await userEvent.type(screen.getByPlaceholderText('Game name…'), `${text}{Enter}`)
  }

  it('is hidden from results until its own chip is turned on', async () => {
    render(<BacklogPage />)
    await searchFor('a')
    expect(await screen.findByText('Wingspan')).toBeInTheDocument()
    expect(screen.queryByText('Indonesia')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'TblTapas' }))
    expect(await screen.findByText('Indonesia')).toBeInTheDocument()
  })

  it('shows a TableTapas match like any other platform, with its backlog chips', async () => {
    render(<BacklogPage />)
    await userEvent.click(screen.getByRole('button', { name: 'TblTapas' }))
    await searchFor('a')

    const row = (await screen.findByText('Indonesia')).closest('li')!
    expect(row).toHaveTextContent('Game ↗')
    expect(row.querySelector('[aria-label*="Favorite"]')).not.toBeNull()
  })

  it('has exactly one TableTapas chip among the site filters', () => {
    render(<BacklogPage />)
    expect(screen.getAllByRole('button', { name: 'TblTapas' })).toHaveLength(1)
  })
})

describe('BacklogPage tag filter', () => {
  // Gaia Project is tagged "live"; Brass: Birmingham is not — both are
  // things actually played (shown under "Add games" > "From your games"),
  // which is exactly where this filter narrows, in place, rather than a
  // separate list of its own.
  function mockFetchWithTags() {
    currentFinishedGames = [
      { id: '1', platform: 'bga', gameName: 'Gaia Project', completedAt: new Date('2026-06-01T00:00:00Z'), completedAgo: '1 day ago', gameUrl: 'https://boardgamearena.com/gaia' },
      { id: '2', platform: 'bga', gameName: 'Brass: Birmingham', completedAt: new Date('2026-06-02T00:00:00Z'), completedAgo: '1 day ago', gameUrl: 'https://boardgamearena.com/brass' },
    ]
    global.fetch = jest.fn(async (url: string) => {
      if (url === '/api/prefs') return { ok: true, json: async () => ({}) }
      if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
      if (url === '/api/game-tags') {
        return { ok: true, json: async () => ({ byPlatform: { bga: { 'gaia project': { tags: ['live'], gameName: 'Gaia Project' } } } }) }
      }
      return { ok: true, json: async () => ({}) }
    }) as unknown as typeof fetch
  }

  async function openPlayedTab() {
    // "played" is already the default source tab, but asserting it explicitly
    // keeps this robust if that default ever changes
    await userEvent.click(screen.getAllByRole('button', { name: 'From your games' })[0])
  }

  it('shows a filter chip for a tag in use', async () => {
    mockFetchWithTags()
    render(<GameTagsProvider><BacklogPage /></GameTagsProvider>)
    expect(await screen.findByRole('button', { name: 'live' })).toBeInTheDocument()
  })

  it('shows the tag filter under "Add games", not among the list tabs above', async () => {
    mockFetchWithTags()
    render(<GameTagsProvider><BacklogPage /></GameTagsProvider>)
    const tagButton = await screen.findByRole('button', { name: 'live' })
    expect(tagButton.closest('[class*="rounded-xl"]')?.textContent).toMatch(/Add games/)
  })

  // The same game picker inside Goals (always mounted, just CSS-hidden
  // behind the other source tabs) can list the same titles — scoped to
  // PlayedPanel's own list so these don't get tripped up by that.
  async function playedList() {
    await openPlayedTab()
    return within(await screen.findByTestId('played-games'))
  }

  it('narrows "From your games" to the selected tag in place, instead of a separate list', async () => {
    mockFetchWithTags()
    render(<GameTagsProvider><BacklogPage /></GameTagsProvider>)
    const list = await playedList()
    expect(await list.findByText('Gaia Project')).toBeInTheDocument()
    expect(await list.findByText('Brass: Birmingham')).toBeInTheDocument()

    await userEvent.click(await screen.findByRole('button', { name: 'live' }))
    expect(await list.findByText('Gaia Project')).toBeInTheDocument()
    expect(list.queryByText('Brass: Birmingham')).toBeNull()
  })

  it('shows the tag on the played row itself', async () => {
    mockFetchWithTags()
    render(<GameTagsProvider><BacklogPage /></GameTagsProvider>)
    const list = await playedList()
    const row = (await list.findByText('Gaia Project')).closest('li')!
    expect(within(row).getByText(/live/)).toBeInTheDocument()
  })

  it('clears back to the full list once the tag is deselected', async () => {
    mockFetchWithTags()
    render(<GameTagsProvider><BacklogPage /></GameTagsProvider>)
    const list = await playedList()
    await userEvent.click(await screen.findByRole('button', { name: 'live' }))
    expect(list.queryByText('Brass: Birmingham')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'live' }))
    expect(await list.findByText('Brass: Birmingham')).toBeInTheDocument()
  })
})

describe('BacklogPage tier and score', () => {
  const item = (name: string) => ({ id: `bga:${name.toLowerCase()}`, platform: 'bga', gameName: name, playUrl: 'https://x', addedAt: '2026-01-01', list: 'play' })
  const finished = (name: string): FinishedGame => ({
    id: `bga:f-${name}`, platform: 'bga', gameName: name, completedAt: new Date('2026-06-01T00:00:00Z'), completedAgo: '1 day ago', gameUrl: 'https://x',
  })

  function mockRanked(tiers: Record<string, string>) {
    global.fetch = jest.fn(async (url: string) => {
      if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [item('Alpha'), item('Bravo'), item('Charlie'), item('Delta')] }) }
      if (url === '/api/ranking') return { ok: true, json: async () => ({ tiers, duels: [] }) }
      if (url === '/api/prefs') return { ok: true, json: async () => ({}) }
      return { ok: true, json: async () => ({}) }
    }) as unknown as typeof fetch
  }
  const rowNames = () => Array.from(document.querySelectorAll('ol > li')).map(li => /Alpha|Bravo|Charlie|Delta/.exec(li.textContent ?? '')?.[0])

  beforeEach(() => {
    localStorage.clear()
    // Delta has never been finished, so it cannot be ranked
    currentFinishedGames = [finished('Alpha'), finished('Bravo'), finished('Charlie')]
    mockRanked({ 'bga:alpha': 'okay', 'bga:bravo': 'top', 'bga:charlie': 'good' })
  })

  it('shows each ranked item\'s tier and score on its row, and nothing for an unranked one', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(document.querySelectorAll('ol > li [data-testid="rank-chip"]')).toHaveLength(3))
    const delta = Array.from(document.querySelectorAll('ol > li')).find(li => /Delta/.test(li.textContent ?? ''))!
    expect(within(delta as HTMLElement).queryByTestId('rank-chip')).toBeNull()
    const bravo = Array.from(document.querySelectorAll('ol > li')).find(li => /Bravo/.test(li.textContent ?? ''))!
    expect(within(bravo as HTMLElement).getByTestId('rank-chip')).toHaveTextContent('Top')
  })

  it('keeps the saved order by default, and can be viewed best score first', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(document.querySelectorAll('ol > li [data-testid="rank-chip"]')).toHaveLength(3))
    expect(rowNames()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])
    await userEvent.click(screen.getByRole('button', { name: 'By score' }))
    // tier first (Top, Good, Okay), games without a score last
    expect(rowNames()).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta'])
    await userEvent.click(screen.getByRole('button', { name: 'My order' }))
    expect(rowNames()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])
  })

  it('turns dragging off in the score view, since a sorted view cannot be reordered', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Drag / })).toHaveLength(4))
    await userEvent.click(screen.getByRole('button', { name: 'By score' }))
    expect(screen.queryByRole('button', { name: /^Drag / })).toBeNull()
  })

  it('remembers the chosen order between visits', async () => {
    const first = render(<BacklogPage />)
    await waitFor(() => expect(document.querySelectorAll('ol > li [data-testid="rank-chip"]')).toHaveLength(3))
    await userEvent.click(screen.getByRole('button', { name: 'By score' }))
    first.unmount()
    render(<BacklogPage />)
    await waitFor(() => expect(document.querySelectorAll('ol > li [data-testid="rank-chip"]')).toHaveLength(3))
    expect(screen.getByRole('button', { name: 'By score' })).toHaveAttribute('aria-pressed', 'true')
    expect(rowNames()).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta'])
  })
})

describe('BacklogPage Long not played tab', () => {
  // Never finished, so both count as long not played ("no history")
  function mockLongUnplayed() {
    global.fetch = jest.fn(async (url: string) => {
      if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
      if (url === '/api/ranking') return { ok: true, json: async () => ({ tiers: { 'bga:alpha': 'top', 'yucata:bravo': 'great' }, duels: [] }) }
      if (url === '/api/reminders') return { ok: true, json: async () => ({ hides: {} }) }
      if (url === '/api/prefs') return { ok: true, json: async () => ({}) }
      return { ok: true, json: async () => ({}) }
    }) as unknown as typeof fetch
  }
  const tab = () => screen.getByRole('button', { name: /^Long not played/ })
  const section = () => screen.getByTestId('long-not-played')
  // Inactive source panels stay mounted, hidden with a CSS class (no stylesheet in jsdom)
  const shown = (el: HTMLElement) => el.closest('.hidden') === null

  beforeEach(() => mockLongUnplayed())

  it('is a source tab under "Add games" with the number of rows', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(tab()).toHaveTextContent('Long not played (2)'))
    expect(tab().closest('[class*="rounded-xl"]')?.textContent).toMatch(/Add games/)
  })

  it('keeps "From your games" as the default tab, with Long not played hidden until chosen', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(tab()).toHaveTextContent('(2)'))
    expect(shown(screen.getByTestId('played-games'))).toBe(true)
    expect(shown(section())).toBe(false)
  })

  it('shows its rows when the tab is clicked, and is no longer under the list on the left', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(tab()).toHaveTextContent('(2)'))
    await userEvent.click(tab())
    expect(shown(section())).toBe(true)
    expect(shown(screen.getByTestId('played-games'))).toBe(false)
    expect(within(section()).getByText('Alpha')).toBeInTheDocument()
    expect(within(section()).getByText('Bravo')).toBeInTheDocument()
    expect(section().closest('[class*="rounded-xl"]')?.textContent).toMatch(/Add games/)
  })

  it('is narrowed by the Sites filter, and the count follows', async () => {
    render(<BacklogPage />)
    await waitFor(() => expect(tab()).toHaveTextContent('(2)'))
    await userEvent.click(tab())
    await userEvent.click(screen.getByRole('button', { name: 'BGA' }))
    expect(within(section()).queryByText('Alpha')).toBeNull()
    expect(within(section()).getByText('Bravo')).toBeInTheDocument()
    expect(tab()).toHaveTextContent('Long not played (1)')
  })

  it('shows no count until hides and ranking have loaded', () => {
    render(<BacklogPage />)
    expect(tab()).toHaveTextContent(/^Long not played$/)
  })
})
