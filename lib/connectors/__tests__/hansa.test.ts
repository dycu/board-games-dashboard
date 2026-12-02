/**
 * @jest-environment node
 */
import { fetchFinishedHansa, fetchHansa } from '../hansa'

const ME = 'b8d0196e-9232-4e58-b4de-29516febac2b'

function finished(id: string, scores: [string, string, number][]) {
  return {
    id, status: 'finished', currentPlayerId: '', turnStartedAt: null,
    updatedAt: '2026-10-12T09:27:26Z', turnTimeoutSeconds: 86400,
    players: scores.map(([name, userId, victoryPoints]) => ({ name, userId, victoryPoints })),
  }
}

function mockGames(games: unknown[]) {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ games, nextCursor: null }) } as Response)
}

describe('fetchFinishedHansa', () => {
  it('ranks players by final victory points', async () => {
    mockGames([finished('g1', [['Me', ME, 34], ['A', 'a', 56], ['B', 'b', 40], ['C', 'c', 21]])])
    const [g] = await fetchFinishedHansa(ME)
    expect(g).toMatchObject({ result: 'lost', rank: 3, playerCount: 4, score: '34' })
    expect(g.opponents).toEqual([{ name: 'A', rank: 1 }, { name: 'B', rank: 2 }, { name: 'C', rank: 4 }])
  })

  it('reports a win, a shared first place as a draw, and skips other players\' games', async () => {
    mockGames([
      finished('g1', [['Me', ME, 60], ['A', 'a', 50]]),
      finished('g2', [['Me', ME, 50], ['A', 'a', 50]]),
      finished('g3', [['X', 'x', 10], ['Y', 'y', 20]]),
    ])
    const games = await fetchFinishedHansa(ME.replace(/-/g, ''))
    expect(games.map(g => g.result)).toEqual(['won', 'draw'])
  })
})

describe('fetchHansa waiting games', () => {
  const seat = (name: string, userId: string, extra: object = {}) => ({ name, userId, ...extra })
  const waiting = (players: ReturnType<typeof seat>[]) => ({
    id: 'w1', status: 'waiting_for_player', playerCount: players.length, players,
    currentPlayerId: '', turnStartedAt: null, updatedAt: '2026-12-01T05:21:51Z', turnTimeoutSeconds: 86400,
  })

  function mockByStatus(byStatus: Record<string, unknown[]>) {
    global.fetch = jest.fn(async (url: string | URL | Request) => {
      const status = new URL(String(url)).searchParams.get('status') ?? ''
      return { ok: true, json: async () => ({ games: byStatus[status] ?? [], nextCursor: null }) } as Response
    }) as unknown as typeof fetch
  }

  it('counts only seats someone has taken, out of the table size, and lists only real opponents', async () => {
    mockByStatus({ waiting_for_player: [waiting([seat('Me', ME), seat('', ''), seat('Player 3', '')])] })
    const games = await fetchHansa(ME)
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({ pending: true, currentPlayer: '1/3 joined — waiting for players', players: [] })
  })

  it('does not count a seat held for an invited player who has not joined', async () => {
    mockByStatus({ waiting_for_player: [waiting([seat('Me', ME), seat('Invitee', '', { invitedUserId: 'u-9' }), seat('Joiner', 'u-2')])] })
    const [g] = await fetchHansa(ME)
    expect(g.currentPlayer).toBe('2/3 joined — waiting for players')
    expect(g.players).toEqual(['Joiner'])
  })

  it('says it is ready once every seat is taken', async () => {
    mockByStatus({ waiting_for_player: [waiting([seat('Me', ME), seat('Other', 'u-2')])] })
    const [g] = await fetchHansa(ME)
    expect(g.currentPlayer).toBe('2/2 joined — waiting to start')
  })
})
