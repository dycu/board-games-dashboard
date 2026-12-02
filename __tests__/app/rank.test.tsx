import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RankPage from '@/app/rank/page'

type Played = { platform: string; gameName: string; gameUrl: string; plays: number; playingNow: number; lastPlayedAt: Date | null }
let played: Played[] = []
let serverState: { tiers: Record<string, string>; duels: unknown[]; reviewed: Record<string, string> } = { tiers: {}, duels: [], reviewed: {} }
let posts: Record<string, unknown>[] = []
jest.mock('@/hooks/usePlayedGames', () => ({ usePlayedGames: () => ({ games: played, loading: false }) }))

const game = (gameName: string): Played => ({ platform: 'bga', gameName, gameUrl: 'https://x', plays: 3, playingNow: 0, lastPlayedAt: null })

beforeEach(() => {
  played = [game('Alpha'), game('Bravo'), game('Charlie'), game('Delta')]
  serverState = { tiers: { 'bga:alpha': 'great', 'bga:bravo': 'great', 'bga:charlie': 'good', 'bga:delta': 'okay' }, duels: [], reviewed: {} }
  posts = []
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return { ok: true, json: async () => ({ ok: true }) } }
    return { ok: true, json: async () => serverState }
  }) as unknown as typeof fetch
})

const rows = () => screen.getAllByRole('listitem').map(li => li.textContent ?? '')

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

  it('offers only Great, Good and Okay for a game that has no tier yet', async () => {
    serverState.tiers = {}
    render(<RankPage />)
    const box = await screen.findByTestId('tier-game')
    expect(box).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Top picks' })).toBeNull()
    expect(within(box.parentElement as HTMLElement).getAllByRole('button').map(b => b.textContent)).toEqual(['Great', 'Good', 'Okay'])
  })
})
