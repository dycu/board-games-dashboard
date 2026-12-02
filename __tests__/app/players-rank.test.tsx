import { render, screen, within } from '@testing-library/react'
import PlayersPage from '@/app/players/page'
import { FinishedGame } from '@/lib/types'

let finishedGames: FinishedGame[] = []
let rankingBody: { tiers: Record<string, string>; duels: unknown[] } = { tiers: {}, duels: [] }

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/players',
}))
jest.mock('@/hooks/useFinishedGamesData', () => ({
  useFinishedGamesData: () => ({ data: { games: finishedGames, errors: [], fetchedAt: '' }, isLoading: false, lastError: null, platformStatuses: {}, refresh: jest.fn() }),
  readFinishedGamesCache: () => null,
}))
jest.mock('@/hooks/useBgaPlayTotals', () => ({ useBgaPlayTotals: () => null, totalsOf: () => [] }))
jest.mock('@/components/OpponentsProvider', () => ({
  useOpponentsContext: () => ({ byPlatform: {}, error: null, saveTags: jest.fn(), setHidden: jest.fn() }),
}))

const fg = (id: string, gameName: string, opponent: string): FinishedGame => ({
  id, platform: 'bga', gameName, completedAt: new Date('2026-06-01T00:00:00Z'), completedAgo: '1 day ago',
  gameUrl: `https://boardgamearena.com/3/${gameName.toLowerCase()}?table=${id}`, result: 'won', rank: 1, playerCount: 2,
  opponents: [{ name: opponent, rank: 2 }],
})

beforeEach(() => {
  finishedGames = [fg('1', 'Azul', 'Alice'), fg('2', 'Azul', 'Alice'), fg('3', 'Gaia Project', 'Alice'), fg('4', 'Gaia Project', 'Bob')]
  rankingBody = { tiers: { 'bga:azul': 'top', 'bga:gaia project': 'good' }, duels: [] }
  global.fetch = jest.fn(async (url: string) => {
    if (url === '/api/ranking') return { ok: true, json: async () => rankingBody }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
})

describe('Players roster: tier and score of the most played game', () => {
  it('shows the tier badge and score next to each person\'s most played game', async () => {
    render(<PlayersPage />)
    const aliceRow = (await screen.findByRole('button', { name: 'Alice' })).closest('div')!
    const chip = await within(aliceRow).findByTestId('rank-chip')
    expect(within(aliceRow).getByText('Azul')).toBeInTheDocument() // her most played game
    expect(chip).toHaveTextContent('Top')
    expect(chip).toHaveTextContent(/★ \d+\.\d/)
  })

  it('shows each person\'s own top game, with that game\'s own tier', async () => {
    render(<PlayersPage />)
    const bobRow = (await screen.findByRole('button', { name: 'Bob' })).closest('div')!
    const chip = await within(bobRow).findByTestId('rank-chip')
    expect(within(bobRow).getByText('Gaia Project')).toBeInTheDocument()
    expect(chip).toHaveTextContent('Good')
  })

  it('shows no chip for a game that is not ranked', async () => {
    rankingBody = { tiers: {}, duels: [] }
    render(<PlayersPage />)
    await screen.findByRole('button', { name: 'Alice' })
    expect(screen.queryByTestId('rank-chip')).toBeNull()
  })
})
