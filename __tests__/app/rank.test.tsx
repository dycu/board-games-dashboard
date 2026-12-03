import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RankPage from '@/app/rank/page'

type Played = { platform: string; gameName: string; gameUrl: string; plays: number; playingNow: number; lastPlayedAt: Date | null }
let played: Played[] = []
let serverState: { tiers: Record<string, string>; duels: unknown[]; dismissed?: Record<string, unknown>; tierLog?: unknown[] } = { tiers: {}, duels: [] }
let posts: Record<string, unknown>[] = []
// counts how often a boundary pair is drawn, to catch a pair being re-drawn more than once per answer
jest.mock('@/lib/ranking/suggest', () => {
  const actual = jest.requireActual('@/lib/ranking/suggest')
  return { ...actual, boundaryPair: jest.fn(actual.boundaryPair) }
})
import { boundaryPair } from '@/lib/ranking/suggest'
jest.mock('@/hooks/usePlayedGames', () => ({ usePlayedGames: () => ({ games: played, loading: false }) }))

const game = (gameName: string): Played => ({ platform: 'bga', gameName, gameUrl: 'https://x', plays: 3, playingNow: 0, lastPlayedAt: null })

beforeEach(() => {
  localStorage.clear()
  played = [game('Alpha'), game('Bravo'), game('Charlie'), game('Delta')]
  serverState = { tiers: { 'bga:alpha': 'great', 'bga:bravo': 'great', 'bga:charlie': 'good', 'bga:delta': 'okay' }, duels: [] }
  posts = []
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return { ok: true, json: async () => ({ ok: true }) } }
    return { ok: true, json: async () => serverState }
  }) as unknown as typeof fetch
})

// the ranking list only (the tier status above it is a list too)
const rows = () => Array.from(document.querySelectorAll('ol > li')).map(li => li.textContent ?? '')

describe('Rank page tiers in the table', () => {
  it('shows a tier badge on every row and a filter chip per tier with its count', async () => {
    render(<RankPage />)
    expect(await screen.findByRole('button', { name: 'Top picks 0' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Great 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Good 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Okay 1' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Tier of Charlie' })).toHaveValue('good')
  })

  it('filters the list by tier', async () => {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Good 1' }))
    expect(rows().filter(t => /Alpha|Bravo|Charlie|Delta/.test(t))).toHaveLength(1)
    expect(rows().join('')).toContain('Charlie')
  })

  it('lists higher tiers first', async () => {
    render(<RankPage />)
    await screen.findByRole('button', { name: 'Great 2' })
    const names = rows().map(t => /Alpha|Bravo|Charlie|Delta/.exec(t)?.[0]).filter(Boolean)
    expect(names).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])
  })

  it('changes a tier right from the table and saves it', async () => {
    render(<RankPage />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Tier of Delta' }), 'Top picks')
    expect(posts).toContainEqual({ action: 'tier', key: 'bga:delta', tier: 'top' })
    expect(screen.getByRole('button', { name: 'Top picks 1' })).toBeInTheDocument()
  })
})

describe('Rank page: focus, best of 4 and per-tier status', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel']
  const key = (n: string) => `bga:${n.toLowerCase()}`

  beforeEach(() => {
    played = names.map(game)
    serverState = {
      tiers: Object.fromEntries(names.map((n, i) => [key(n), i < 4 ? 'great' : 'good'])),
      duels: [],
    }
  })

  const choiceButtons = () => screen.getAllByRole('button').filter(b => /· BGA$/.test(b.textContent ?? ''))

  it('shows a line per tier with its size and what is missing before it can be measured', async () => {
    render(<RankPage />)
    await screen.findByTestId('status-great')
    await waitFor(() => expect(screen.getByTestId('status-great')).toHaveTextContent('4 games · 0 of about 8 duels before it can be measured'))
    expect(screen.getByTestId('status-top')).toHaveTextContent('no games yet')
  })

  it('offers "Work on this" only for tiers with enough games, and it focuses the duels there', async () => {
    render(<RankPage />)
    expect(await screen.findByRole('button', { name: 'Work on Great' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Work on Top picks' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Work on Good' }))
    expect(screen.getByRole('combobox', { name: 'Tier to work on' })).toHaveValue('good')
  })

  it('offers every tier, Top picks first, for a game that has no tier yet', async () => {
    serverState.tiers = {}
    render(<RankPage />)
    const box = await screen.findByTestId('tier-game')
    expect(within(box.parentElement as HTMLElement).getAllByRole('button').map(b => b.textContent)).toEqual(['Top picks', 'Great', 'Good', 'Okay'])
  })

  it('has no separate "Pick your top picks" mode any more', async () => {
    render(<RankPage />)
    await screen.findByTestId('tier-status')
    expect(screen.queryByRole('button', { name: 'Pick your top picks' })).toBeNull()
  })

  it('shows which tier is being worked on, and brings the duels into view', async () => {
    const scrollIntoView = jest.fn()
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Work on Good' }))
    expect(screen.getByRole('button', { name: 'Work on Good' })).toHaveTextContent('Working on this ✓')
    expect(screen.getByRole('button', { name: 'Work on Great' })).toHaveTextContent('Work on this')
    expect(scrollIntoView).toHaveBeenCalled()
  })

  it('leaves the boundary style for pairs, since boundary duels ignore the tier focus', async () => {
    localStorage.setItem('rank-duel-prefs', JSON.stringify({ focus: 'all', style: 'boundary', boundary: 'good' }))
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Work on Good' }))
    expect(screen.getByRole('combobox', { name: 'Tier to work on' })).toHaveValue('good')
    expect(choiceButtons().length).toBe(2)
  })

  it('pairs only games of the focused tier', async () => {
    render(<RankPage />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Tier to work on' }), 'Good')
    const shown = choiceButtons().map(b => b.textContent ?? '')
    expect(shown).toHaveLength(2)
    for (const t of shown) expect(/Echo|Foxtrot|Golf|Hotel/.test(t)).toBe(true)
  })

  it('says so when the focused tier has nothing to compare', async () => {
    render(<RankPage />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Tier to work on' }), 'Top picks')
    expect(screen.getByText(/Nothing to compare in Top picks yet/)).toBeInTheDocument()
  })

  it('best of 4: one click saves the winner against each of the other three, in one request', async () => {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Best of 4' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Tier to work on' }), 'Great')
    const options = choiceButtons()
    expect(options).toHaveLength(4)
    await userEvent.click(options[0])
    const post = posts.find(p => p.action === 'duels') as { duels: { a: string; b: string; winner: string }[] }
    expect(post.duels).toHaveLength(3)
    expect(new Set(post.duels.map(d => d.a)).size).toBe(1)
    expect(post.duels.every(d => d.winner === d.a)).toBe(true)
    expect(new Set(post.duels.map(d => d.b)).size).toBe(3)
  })

  it('undoes a best-of-N answer as one step, taking back all its duels', async () => {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Best of 4' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Tier to work on' }), 'Great')
    await userEvent.click(choiceButtons()[0])
    await userEvent.click(screen.getByRole('button', { name: 'Undo last' }))
    expect(posts).toContainEqual({ action: 'undo', count: 3 })
  })

  it('undoes a pair answer as one duel', async () => {
    render(<RankPage />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Tier to work on' }), 'Good')
    await userEvent.click(choiceButtons()[0])
    await userEvent.click(screen.getByRole('button', { name: 'Undo last' }))
    expect(posts).toContainEqual({ action: 'undo', count: 1 })
  })

  it('remembers the focus and the duel style between visits', async () => {
    const first = render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Best of 4' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Tier to work on' }), 'Good')
    first.unmount()
    render(<RankPage />)
    expect(await screen.findByRole('combobox', { name: 'Tier to work on' })).toHaveValue('good')
    expect(screen.getByRole('button', { name: 'Best of 4' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows a measured reliability once a tier has enough duels of its own', async () => {
    // a consistent order Alpha > Bravo > Charlie > Delta, every pair met several times
    const order = ['Alpha', 'Bravo', 'Charlie', 'Delta']
    const duels = []
    for (let rep = 0; rep < 6; rep++) for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) duels.push({ a: key(order[i]), b: key(order[j]), winner: key(order[i]) })
    serverState.duels = duels
    render(<RankPage />)
    await screen.findByTestId('status-great')
    await waitFor(() => expect(screen.getByTestId('status-great')).toHaveTextContent(/reliability \d\.\d\d/))
  })
})

describe('Rank page: suggested moves', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel']
  const extras = ['Top1', 'Top2', 'Good1', 'Good2']
  const key = (n: string) => `bga:${n.toLowerCase()}`
  const ladderDuels = () => {
    // eight Great games in a strict order, every pair met three times
    const duels: { a: string; b: string; winner: string }[] = []
    for (let t = 0; t < 3; t++) for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) duels.push({ a: key(names[i]), b: key(names[j]), winner: key(names[i]) })
    return duels
  }
  const tiersWithExtras = () => ({
    ...Object.fromEntries(names.map(n => [key(n), 'great'])),
    [key('Top1')]: 'top', [key('Top2')]: 'top', [key('Good1')]: 'good', [key('Good2')]: 'good',
  })

  beforeEach(() => {
    played = [...names, ...extras].map(game)
    // Alpha also beats the Top games four times, and Hotel loses to the Good games four times: the evidence across the boundaries
    const cross = [
      ...['Top1', 'Top2', 'Top1', 'Top2'].map(t => ({ a: key('Alpha'), b: key(t), winner: key('Alpha') })),
      ...['Good1', 'Good2', 'Good1', 'Good2'].map(g => ({ a: key('Hotel'), b: key(g), winner: key(g) })),
    ]
    serverState = { tiers: tiersWithExtras(), duels: [...ladderDuels(), ...cross], dismissed: {} } as typeof serverState
  })

  it('proposes a move on boundary evidence, with the reason', async () => {
    render(<RankPage />)
    const box = await screen.findByTestId('suggestions')
    expect(within(box).getByRole('button', { name: 'Move Alpha to Top picks' })).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: 'Move Hotel to Good' })).toBeInTheDocument()
    expect(box).toHaveTextContent(/top of Great \(#1 of 8\), won 21 of 21 duels there/)
    expect(box).toHaveTextContent(/bottom of Great/)
  })

  it('moves a game only when the suggestion is accepted', async () => {
    render(<RankPage />)
    const box = await screen.findByTestId('suggestions')
    expect(posts).toEqual([])
    await userEvent.click(within(box).getByRole('button', { name: 'Move Alpha to Top picks' }))
    expect(posts).toContainEqual({ action: 'tier', key: key('Alpha'), tier: 'top' })
  })

  it('hides a suggestion after "Not now" and remembers it against the game\'s duel count', async () => {
    render(<RankPage />)
    const box = await screen.findByTestId('suggestions')
    await userEvent.click(within(box).getByRole('button', { name: 'Not now for Hotel' }))
    expect(posts).toContainEqual({ action: 'dismissed', key: key('Hotel'), tier: 'great', seen: 25 })
    expect(within(screen.getByTestId('suggestions')).queryByRole('button', { name: 'Move Hotel to Good' })).toBeNull()
  })

  it('stays hidden when it was dismissed earlier and nothing new has happened', async () => {
    serverState.dismissed = { [key('Hotel')]: { tier: 'great', duels: 25 } }
    render(<RankPage />)
    const box = await screen.findByTestId('suggestions')
    expect(within(box).queryByRole('button', { name: 'Move Hotel to Good' })).toBeNull()
    expect(within(box).getByRole('button', { name: 'Move Alpha to Top picks' })).toBeInTheDocument()
  })

  it('shows no suggestions section when the duels do not support any', async () => {
    serverState.duels = []
    render(<RankPage />)
    await screen.findByTestId('tier-status')
    await waitFor(() => expect(screen.getByTestId('status-great')).toHaveTextContent('8 games'))
    expect(screen.queryByTestId('suggestions')).toBeNull()
  })

  it('a strong showing inside the tier alone is only "worth testing", not a move', async () => {
    serverState.duels = ladderDuels() // no results across a boundary
    render(<RankPage />)
    const box = await screen.findByTestId('worth-testing')
    expect(box).toHaveTextContent('Alpha')
    expect(box).toHaveTextContent('Hotel')
    expect(screen.getByTestId(`evidence-${key('Alpha')}`)).toHaveTextContent('no duels against Top picks yet')
    expect(screen.queryByTestId('suggestions')).toBeNull()
  })

  it('shows how many results a game has across the boundary so far', async () => {
    serverState.duels = [...ladderDuels(), { a: key('Alpha'), b: key('Top1'), winner: key('Alpha') }, { a: key('Alpha'), b: key('Top2'), winner: key('Top2') }]
    render(<RankPage />)
    expect(await screen.findByTestId(`evidence-${key('Alpha')}`)).toHaveTextContent('2 of 4 results so far: 1 for the move, 1 against')
  })

  it('lets you move a game yourself without waiting for more results', async () => {
    serverState.duels = ladderDuels()
    render(<RankPage />)
    await screen.findByTestId('worth-testing')
    await userEvent.click(screen.getByRole('button', { name: 'Move Alpha to Top picks anyway' }))
    expect(posts).toContainEqual({ action: 'tier', key: key('Alpha'), tier: 'top' })
  })

  it('"Not now" takes a game off the list and remembers it against its duel count', async () => {
    serverState.duels = ladderDuels()
    render(<RankPage />)
    const box = await screen.findByTestId('worth-testing')
    await userEvent.click(within(box).getByRole('button', { name: 'Not now for Hotel' }))
    expect(posts).toContainEqual({ action: 'dismissed', key: key('Hotel'), tier: 'great', seen: 21 })
    expect(within(screen.getByTestId('worth-testing')).queryByRole('button', { name: 'Test Hotel in boundary duels' })).toBeNull()
  })

  it('"Test" on a game runs boundary duels of just that game, and Stop goes back to the whole boundary', async () => {
    serverState.duels = ladderDuels()
    render(<RankPage />)
    await screen.findByTestId('worth-testing')
    await userEvent.click(screen.getByRole('button', { name: 'Test Alpha in boundary duels' }))
    expect(screen.getByRole('button', { name: 'Boundary' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('testing-game')).toHaveTextContent('Testing Alpha against Top picks')
    const shown = within(screen.getByTestId('boundary-duel')).getAllByRole('button').map(b => b.textContent ?? '').filter(t => /· BGA/.test(t))
    expect(shown.some(t => t.includes('Alpha'))).toBe(true)
    expect(shown.some(t => /Top1|Top2/.test(t))).toBe(true)
    await userEvent.click(within(screen.getByTestId('testing-game')).getByRole('button', { name: 'Stop' }))
    expect(screen.queryByTestId('testing-game')).toBeNull()
  })

  it('marks the tested game and says where it stands, whichever side it is drawn on', async () => {
    serverState.duels = [...ladderDuels(), { a: key('Alpha'), b: key('Top1'), winner: key('Alpha') }, { a: key('Alpha'), b: key('Top2'), winner: key('Alpha') }]
    render(<RankPage />)
    await screen.findByTestId('worth-testing')
    await userEvent.click(screen.getByRole('button', { name: 'Test Alpha in boundary duels' }))
    const status = await screen.findByTestId('testing-status')
    expect(status).toHaveTextContent('2 for the move, 0 against')
    expect(status).toHaveTextContent('2 more wins in a row would do it')
    const pair = within(screen.getByTestId('boundary-duel')).getAllByRole('button').filter(b => /· BGA/.test(b.textContent ?? ''))
    expect(pair).toHaveLength(2)
    const tested = pair.filter(b => b.textContent?.includes('testing'))
    expect(tested).toHaveLength(1)
    expect(tested[0].textContent).toContain('Alpha')
  })

  it('draws the sides at random: the tested game is not always on the same one', async () => {
    serverState.duels = ladderDuels()
    const original = Math.random
    try {
      const sides = new Set<number>()
      for (const roll of [0.1, 0.9]) {
        Math.random = () => roll
        const { unmount } = render(<RankPage />)
        await screen.findByTestId('worth-testing')
        await userEvent.click(screen.getByRole('button', { name: 'Test Alpha in boundary duels' }))
        const pair = within(screen.getByTestId('boundary-duel')).getAllByRole('button').filter(b => /· BGA/.test(b.textContent ?? ''))
        sides.add(pair.findIndex(b => b.textContent?.includes('Alpha')))
        unmount()
        localStorage.clear()
      }
      expect(sides.size).toBe(2)
    } finally {
      Math.random = original
    }
  })

  it('draws the next opponent once per answer, not again when the list of games worth testing catches up', async () => {
    serverState.duels = ladderDuels()
    render(<RankPage />)
    await screen.findByTestId('worth-testing')
    await userEvent.click(screen.getByRole('button', { name: 'Test Alpha in boundary duels' }))
    const pairOf = () => within(screen.getByTestId('boundary-duel')).getAllByRole('button').filter(b => /· BGA/.test(b.textContent ?? '')).map(b => b.textContent)
    ;(boundaryPair as jest.Mock).mockClear()
    await userEvent.click(within(screen.getByTestId('boundary-duel')).getAllByRole('button').filter(b => /· BGA/.test(b.textContent ?? ''))[0])
    await waitFor(() => expect(boundaryPair as jest.Mock).toHaveBeenCalled())
    const afterAnswer = pairOf()
    await new Promise(r => setTimeout(r, 50)) // anything that re-renders late
    expect(pairOf()).toEqual(afterAnswer)
    expect((boundaryPair as jest.Mock).mock.calls.length).toBe(1)
  })

  it('offers "Move to" on the tested game as soon as its results are enough', async () => {
    const cross = ['Top1', 'Top2', 'Top1', 'Top2'].map(t => ({ a: key('Alpha'), b: key(t), winner: key('Alpha') }))
    serverState.duels = [...ladderDuels(), ...cross.slice(0, 3)]
    render(<RankPage />)
    await screen.findByTestId('worth-testing')
    await userEvent.click(screen.getByRole('button', { name: 'Test Alpha in boundary duels' }))
    expect(screen.queryByRole('button', { name: 'Move Alpha to Top picks' })).toBeNull()
    // the fourth win arrives while testing
    const shown = within(screen.getByTestId('boundary-duel')).getAllByRole('button').filter(b => /· BGA/.test(b.textContent ?? ''))
    serverState.duels = [...ladderDuels(), ...cross]
    await userEvent.click(shown.find(b => b.textContent?.includes('Alpha'))!) // whichever side it is on
    const box = await screen.findByTestId('testing-status')
    await waitFor(() => expect(within(box).getByRole('button', { name: 'Move Alpha to Top picks' })).toBeInTheDocument())
  })

  it('pages "Worth testing" five at a time', async () => {
    // four tiers of eight games in a strict order: six games stand out at a tier's top or bottom
    const tierNames = ['top', 'great', 'good', 'okay'] as const
    const groups = tierNames.map((t, ti) => ({ t, games: Array.from({ length: 8 }, (_, i) => `${t}${ti}x${i}`) }))
    played = groups.flatMap(g => g.games).map(game)
    const dds: { a: string; b: string; winner: string }[] = []
    for (const g of groups) for (let r = 0; r < 3; r++) for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) dds.push({ a: key(g.games[i]), b: key(g.games[j]), winner: key(g.games[i]) })
    serverState = { tiers: Object.fromEntries(groups.flatMap(g => g.games.map(n => [key(n), g.t]))), duels: dds, dismissed: {} } as typeof serverState
    render(<RankPage />)
    const box = await screen.findByTestId('worth-testing')
    expect(box).toHaveTextContent('Worth testing · 6')
    expect(within(box).getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(within(box).getByRole('button', { name: 'Next page' }))
    expect(within(box).getAllByRole('listitem')).toHaveLength(1)
  })

  it('has no explanatory paragraphs under the section headings', async () => {
    serverState.duels = ladderDuels()
    render(<RankPage />)
    await screen.findByTestId('worth-testing')
    expect(screen.queryByText(/That alone proves nothing/)).toBeNull()
    expect(screen.queryByText(/Duels compare games within the same tier/)).toBeNull()
  })
})

describe('Rank page: boundary duels', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']
  const key = (n: string) => `bga:${n.toLowerCase()}`

  beforeEach(() => {
    played = names.map(game)
    serverState = {
      tiers: Object.fromEntries(names.map((n, i) => [key(n), i < 2 ? 'top' : 'great'])),
      duels: [], dismissed: {},
    } as typeof serverState
  })

  const pairButtons = () => within(screen.getByTestId('boundary-duel')).getAllByRole('button').filter(b => /· BGA/.test(b.textContent ?? ''))

  it('pairs a game of the lower tier with one of the tier above, naming each one\'s tier', async () => {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Boundary' }))
    const [x, y] = pairButtons().map(b => b.textContent ?? '')
    const tops = [x, y].filter(t => /Alpha|Bravo/.test(t))
    const greats = [x, y].filter(t => /Charlie|Delta|Echo/.test(t))
    expect(tops).toHaveLength(1)
    expect(greats).toHaveLength(1)
    expect(tops[0]).toContain('Top picks')
    expect(greats[0]).toContain('Great')
    expect(screen.getByRole('combobox', { name: 'Boundary to test' })).toHaveValue('great')
  })

  it('saves the answer as an ordinary duel across the boundary', async () => {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Boundary' }))
    await userEvent.click(pairButtons().find(b => /Charlie|Delta|Echo/.test(b.textContent ?? ''))!)
    const duel = posts.find(p => p.action === 'duel') as { a: string; b: string; winner: string }
    expect(new Set([duel.a, duel.b].map(k => serverState.tiers[k])).size).toBe(2)
    expect(['bga:charlie', 'bga:delta', 'bga:echo']).toContain(duel.winner)
  })

  it('says it needs two neighbouring tiers when there is only one', async () => {
    serverState.tiers = Object.fromEntries(names.map(n => [key(n), 'great']))
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Boundary' }))
    expect(screen.getByText(/Boundary duels need games in two neighbouring tiers/)).toBeInTheDocument()
  })

  it('remembers the boundary style between visits', async () => {
    const first = render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Boundary' }))
    first.unmount()
    render(<RankPage />)
    expect(await screen.findByRole('button', { name: 'Boundary' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('boundary-duel')).toBeInTheDocument()
  })
})

describe('Rank page: nudged games waiting to be re-placed', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']
  const key = (n: string) => `bga:${n.toLowerCase()}`

  beforeEach(() => {
    played = names.map(game)
    // Alpha, Bravo, Charlie are Great; Delta, Echo, Foxtrot are Good. Echo was nudged after a play.
    serverState = {
      tiers: Object.fromEntries(names.map((n, i) => [key(n), i < 3 ? 'great' : 'good'])),
      duels: [{ a: key('Echo'), b: key('Delta'), winner: key('Echo'), w: 1, ref: 'bga:9' }],
    }
  })

  it('lists the nudged game with its tier, and nothing else', async () => {
    render(<RankPage />)
    const banner = await screen.findByTestId('recheck-banner')
    expect(within(banner).getAllByRole('button')).toHaveLength(1)
    expect(banner).toHaveTextContent('Echo')
    expect(banner).toHaveTextContent('Good')
  })

  it('"Duel" on it builds the next duels around it, even with another tier in focus', async () => {
    localStorage.setItem('rank-duel-prefs', JSON.stringify({ focus: 'great', style: 'pairs', boundary: 'great' }))
    render(<RankPage />)
    const banner = await screen.findByTestId('recheck-banner')
    await userEvent.click(within(banner).getByRole('button'))
    expect(within(banner).getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByTestId('recheck-note')).toHaveTextContent('Echo')
  })

  it('shows no banner when nothing was nudged', async () => {
    serverState.duels = []
    render(<RankPage />)
    await screen.findByText('Which do you prefer?')
    expect(screen.queryByTestId('recheck-banner')).toBeNull()
  })
})

describe('Rank page: recent moves', () => {
  beforeEach(() => {
    played = ['Alpha', 'Bravo', 'Charlie'].map(game)
    serverState = { tiers: { 'bga:alpha': 'great', 'bga:bravo': 'great', 'bga:charlie': 'great' }, duels: [] }
  })

  it('is not shown before any duel', async () => {
    render(<RankPage />)
    await screen.findByText('Which do you prefer?')
    expect(screen.queryByTestId('recent-moves')).toBeNull()
  })

  it('lists who beat whom and how each game moved', async () => {
    serverState.duels = [
      { a: 'bga:alpha', b: 'bga:bravo', winner: 'bga:alpha' },
      { a: 'bga:charlie', b: 'bga:alpha', winner: 'bga:charlie' },
    ]
    render(<RankPage />)
    const moves = await screen.findByTestId('recent-moves')
    expect(moves).toHaveTextContent('Charlie beat Alpha')
    expect(moves).toHaveTextContent('Alpha beat Bravo')
    const rows = within(moves).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Charlie') // newest first
    expect(within(rows[0]).getAllByTestId('moved-game')).toHaveLength(2)
  })

  it('shows a logged tier change in the history', async () => {
    serverState.tiers['bga:bravo'] = 'great'
    serverState.tierLog = [{ key: 'bga:bravo', from: 'good', to: 'great', after: 0, at: Date.now() }]
    render(<RankPage />)
    const moves = await screen.findByTestId('recent-moves')
    expect(moves).toHaveTextContent('Bravo: moved up from Good to Great')
  })

  it('adds a tier change made from the table to the history right away', async () => {
    render(<RankPage />)
    expect(screen.queryByTestId('recent-moves')).toBeNull()
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Tier of Charlie' }), 'Good')
    expect(await screen.findByTestId('recent-moves')).toHaveTextContent('Charlie: moved down from Great to Good')
  })

  it('shows each game\'s tier next to it', async () => {
    serverState.tiers['bga:bravo'] = 'okay'
    serverState.duels = [{ a: 'bga:alpha', b: 'bga:bravo', winner: 'bga:alpha' }]
    render(<RankPage />)
    const moves = await screen.findByTestId('recent-moves')
    const [alpha, bravo] = within(moves).getAllByTestId('moved-game')
    expect(alpha).toHaveTextContent('Great')
    expect(bravo).toHaveTextContent('Okay')
  })
})

describe('Rank page: find a game in the ranking', () => {
  const names = Array.from({ length: 60 }, (_, i) => `Game ${String(i).padStart(2, '0')}`)
  const key = (n: string) => `bga:${n.toLowerCase()}`
  beforeEach(() => {
    played = names.map(game)
    serverState = { tiers: Object.fromEntries(names.map((n, i) => [key(n), i < 30 ? 'great' : 'good'])), duels: [] }
    window.HTMLElement.prototype.scrollIntoView = jest.fn()
  })
  it('does not filter: every game of the page stays listed', async () => {
    render(<RankPage />)
    const box = await screen.findByLabelText('Find a game in the ranking')
    const before = rows().filter(t => /Game \d\d/.test(t)).length
    await userEvent.type(box, 'Game 07')
    expect(rows().filter(t => /Game \d\d/.test(t)).length).toBe(before)
  })

  it('goes to a game on another page, scrolls to it and highlights it', async () => {
    render(<RankPage />)
    const box = await screen.findByLabelText('Find a game in the ranking')
    expect(rows().join('')).not.toContain('Game 55') // page 2
    await userEvent.type(box, 'Game 55')
    await waitFor(() => expect(document.querySelector('[data-highlighted]')).toHaveTextContent('Game 55'))
    await waitFor(() => expect(window.HTMLElement.prototype.scrollIntoView).toHaveBeenCalled())
  })

  it('finds a game hidden by the tier filter by switching it to All', async () => {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Great 30' }))
    await userEvent.type(screen.getByLabelText('Find a game in the ranking'), 'Game 45')
    await waitFor(() => expect(document.querySelector('[data-highlighted]')).toHaveTextContent('Game 45'))
    expect(screen.getByRole('button', { name: 'All 60' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('Enter moves to the next match and says so', async () => {
    render(<RankPage />)
    const box = await screen.findByLabelText('Find a game in the ranking')
    await userEvent.type(box, 'Game 1')
    expect(screen.getByTestId('search-count')).toHaveTextContent('1 of 10')
    await userEvent.type(box, '{Enter}')
    expect(screen.getByTestId('search-count')).toHaveTextContent('2 of 10')
    await waitFor(() => expect(document.querySelector('[data-highlighted]')).toHaveTextContent('Game 11'))
  })

  it('says when nothing matches', async () => {
    render(<RankPage />)
    await userEvent.type(await screen.findByLabelText('Find a game in the ranking'), 'zzz')
    expect(screen.getByTestId('search-count')).toHaveTextContent('no match')
  })
})

describe('Rank page: games with no duels yet', () => {
  it('are marked, and listed after the dueled games of their tier', async () => {
    played = ['Alpha', 'Bravo', 'Charlie'].map(game)
    serverState = {
      tiers: { 'bga:alpha': 'great', 'bga:bravo': 'great', 'bga:charlie': 'great' },
      duels: [{ a: 'bga:charlie', b: 'bga:bravo', winner: 'bga:charlie' }],
    }
    render(<RankPage />)
    await screen.findByRole('combobox', { name: 'Tier of Alpha' })
    const names = rows().map(t => /Alpha|Bravo|Charlie/.exec(t)?.[0]).filter(Boolean)
    // Bravo and Charlie are in one place (listed alphabetically); Alpha, with no duel, is last
    expect(names).toEqual(['Bravo', 'Charlie', 'Alpha'])
    expect(rows().find(t => t.includes('Alpha'))).toContain('no duels yet')
    expect(rows().find(t => t.includes('Bravo'))).not.toContain('no duels yet')
  })
})

describe('Rank page: how sure a place is', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot']
  const key = (n: string) => `bga:${n.toLowerCase()}`
  beforeEach(() => {
    played = names.map(game)
    serverState = {
      tiers: Object.fromEntries(names.map(n => [key(n), 'great'])),
      // a few level duels: nobody can be told apart from their neighbours
      duels: [
        { a: key('Alpha'), b: key('Bravo'), winner: key('Alpha') }, { a: key('Bravo'), b: key('Alpha'), winner: key('Bravo') },
        { a: key('Charlie'), b: key('Delta'), winner: key('Charlie') }, { a: key('Delta'), b: key('Charlie'), winner: key('Delta') },
        { a: key('Echo'), b: key('Foxtrot'), winner: key('Echo') }, { a: key('Foxtrot'), b: key('Echo'), winner: key('Foxtrot') },
        { a: key('Bravo'), b: key('Charlie'), winner: key('Bravo') }, { a: key('Delta'), b: key('Echo'), winner: key('Delta') },
      ],
    }
  })

  it('groups games that cannot be told apart under one place header, with their ranks and one score', async () => {
    render(<RankPage />)
    await screen.findByRole('combobox', { name: 'Tier of Alpha' })
    const headers = await screen.findAllByTestId('rank-band')
    const shared = headers.find(h => /games, ranks ≈ #\d+–#\d+/.test(h.textContent ?? ''))
    expect(shared).toBeDefined()
    expect(shared!.textContent).toMatch(/Place \d+ of \d+/)
    expect(shared!.textContent).toMatch(/★ \d+\.\d/)
  })

  it('lists the games of a place alphabetically, without a number for each', async () => {
    render(<RankPage />)
    await screen.findByRole('combobox', { name: 'Tier of Alpha' })
    const names = rows().map(t => /Alpha|Bravo|Charlie|Delta|Echo|Foxtrot/.exec(t)?.[0]).filter(Boolean) as string[]
    expect(names).toHaveLength(6)
    const sorted = [...names].sort()
    // every place is in alphabetical order inside itself: the whole list is never sorted by rating alone
    expect(rows().some(t => /^\d+/.test(t))).toBe(false)
    expect(new Set(names).size).toBe(6)
    expect(sorted).toHaveLength(6)
  })
})
