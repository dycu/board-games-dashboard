import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RankPage from '@/app/rank/page'

type Played = { platform: string; gameName: string; gameUrl: string; plays: number; playingNow: number; lastPlayedAt: Date | null }
let played: Played[] = []
let serverState: { tiers: Record<string, string>; duels: unknown[]; reviewed: Record<string, string>; dismissed?: Record<string, unknown> } = { tiers: {}, duels: [], reviewed: {} }
let posts: Record<string, unknown>[] = []
jest.mock('@/hooks/usePlayedGames', () => ({ usePlayedGames: () => ({ games: played, loading: false }) }))

const game = (gameName: string): Played => ({ platform: 'bga', gameName, gameUrl: 'https://x', plays: 3, playingNow: 0, lastPlayedAt: null })

beforeEach(() => {
  localStorage.clear()
  played = [game('Alpha'), game('Bravo'), game('Charlie'), game('Delta')]
  serverState = { tiers: { 'bga:alpha': 'great', 'bga:bravo': 'great', 'bga:charlie': 'good', 'bga:delta': 'okay' }, duels: [], reviewed: {} }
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
    const names = rows().map(t => /Alpha|Bravo|Charlie|Delta/.exec(t)?.[0])
    expect(names).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])
  })

  it('changes a tier right from the table and saves it', async () => {
    render(<RankPage />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Tier of Delta' }), 'Top picks')
    expect(posts).toContainEqual({ action: 'tier', key: 'bga:delta', tier: 'top' })
    expect(screen.getByRole('button', { name: 'Top picks 1' })).toBeInTheDocument()
  })
})

describe('Rank page: pick your top picks', () => {
  async function openPass() {
    render(<RankPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Pick your top picks' }))
  }

  it('goes through the tier one game at a time, best first, promoting or keeping each', async () => {
    await openPass()
    expect(screen.getByTestId('split-game')).toHaveTextContent('Alpha')
    expect(screen.getByText('2 left in Great')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Move to Top picks/ }))
    expect(posts).toContainEqual({ action: 'tier', key: 'bga:alpha', tier: 'top' })
    expect(screen.getByTestId('split-game')).toHaveTextContent('Bravo')

    await userEvent.click(screen.getByRole('button', { name: 'Keep in Great' }))
    expect(posts).toContainEqual({ action: 'reviewed', key: 'bga:bravo', tier: 'great' })
    expect(screen.getByText(/Everything in Great has been looked at/)).toBeInTheDocument()
  })

  it('resumes where it left off: games already reviewed are not shown again', async () => {
    serverState.reviewed = { 'bga:alpha': 'great' }
    await openPass()
    expect(screen.getByTestId('split-game')).toHaveTextContent('Bravo')
  })

  it('undoes the last decision and shows that game again', async () => {
    await openPass()
    await userEvent.click(screen.getByRole('button', { name: /Move to Top picks/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Undo last' }))
    expect(posts).toContainEqual({ action: 'tier', key: 'bga:alpha', tier: 'great' })
    expect(screen.getByTestId('split-game')).toHaveTextContent('Alpha')
  })

  it('works from the keyboard: up promotes, right keeps', async () => {
    await openPass()
    await userEvent.keyboard('{ArrowUp}')
    expect(posts).toContainEqual({ action: 'tier', key: 'bga:alpha', tier: 'top' })
    await userEvent.keyboard('{ArrowRight}')
    expect(posts).toContainEqual({ action: 'reviewed', key: 'bga:bravo', tier: 'great' })
  })

  it('can go through a lower tier too, promoting a step up', async () => {
    await openPass()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Tier to go through' }), 'Good')
    expect(screen.getByTestId('split-game')).toHaveTextContent('Charlie')
    await userEvent.click(screen.getByRole('button', { name: /Move to Great/ }))
    expect(posts).toContainEqual({ action: 'tier', key: 'bga:charlie', tier: 'great' })
  })

  it('offers every tier, Top picks first, for a game that has no tier yet', async () => {
    serverState.tiers = {}
    render(<RankPage />)
    const box = await screen.findByTestId('tier-game')
    expect(box).toBeInTheDocument()
    expect(within(box.parentElement as HTMLElement).getAllByRole('button').map(b => b.textContent)).toEqual(['Top picks', 'Great', 'Good', 'Okay'])
  })
})

describe('Rank page: focus, best of 4 and per-tier status', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel']
  const key = (n: string) => `bga:${n.toLowerCase()}`

  beforeEach(() => {
    played = names.map(game)
    serverState = {
      tiers: Object.fromEntries(names.map((n, i) => [key(n), i < 4 ? 'great' : 'good'])),
      duels: [], reviewed: {},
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
  const key = (n: string) => `bga:${n.toLowerCase()}`

  beforeEach(() => {
    played = names.map(game)
    // eight Great games in a strict order, every pair met three times
    const duels: { a: string; b: string; winner: string }[] = []
    for (let t = 0; t < 3; t++) for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) duels.push({ a: key(names[i]), b: key(names[j]), winner: key(names[i]) })
    serverState = { tiers: Object.fromEntries(names.map(n => [key(n), 'great'])), duels, reviewed: {}, dismissed: {} } as typeof serverState
  })

  it('proposes the clear winner for Top picks and the clear loser for Good, with the reason', async () => {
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
    expect(posts).toContainEqual({ action: 'dismissed', key: key('Hotel'), tier: 'great', seen: 21 })
    expect(within(screen.getByTestId('suggestions')).queryByRole('button', { name: 'Move Hotel to Good' })).toBeNull()
  })

  it('stays hidden when it was dismissed earlier and nothing new has happened', async () => {
    serverState.dismissed = { [key('Hotel')]: { tier: 'great', duels: 21 } }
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
})

describe('Rank page: boundary duels', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']
  const key = (n: string) => `bga:${n.toLowerCase()}`

  beforeEach(() => {
    played = names.map(game)
    serverState = {
      tiers: Object.fromEntries(names.map((n, i) => [key(n), i < 2 ? 'top' : 'great'])),
      duels: [], reviewed: {}, dismissed: {},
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
