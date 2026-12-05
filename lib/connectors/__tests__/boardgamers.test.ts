jest.mock('@vercel/kv', () => ({ kv: { get: jest.fn(), set: jest.fn(), del: jest.fn() } }))

import { kv } from '@vercel/kv'
import { fetchBoardgamers, fetchFinishedBoardgamers } from '../boardgamers'

const mockFetch = jest.fn()
global.fetch = mockFetch
const store = new Map<string, unknown>()

const MY_ID = '6aaa97a4354e2399e5e3a1f3'
const session = { cookie: 'refreshToken=abc123', userId: MY_ID }

beforeEach(() => {
  mockFetch.mockReset()
  store.clear()
  ;(kv.get as jest.Mock).mockImplementation(async (k: string) => store.get(k) ?? null)
  ;(kv.set as jest.Mock).mockImplementation(async (k: string, v: unknown) => { store.set(k, v); return 'OK' })
  ;(kv.del as jest.Mock).mockImplementation(async (k: string) => { store.delete(k); return 1 })
})

function mockActiveGame(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    _id: 'Cynical-rune-7354',
    players: [
      { _id: 'opponent-id', name: 'Mouthbreather907', dropped: false, quit: false },
      { _id: MY_ID, name: 'Dycu', dropped: false, quit: false },
      { _id: 'third-id', name: 'PlntCrvn', dropped: false, quit: false },
    ],
    currentPlayers: [{ _id: 'opponent-id', deadline: '2026-10-28T00:00:00.000Z' }],
    game: { name: 'gaia-project' },
    status: 'active',
    lastMove: '2026-10-22T10:51:04.756Z',
    ...overrides,
  }
}

describe('fetchBoardgamers', () => {
  // The History tab lists what started since yesterday from these
  it('says a game began when its last seat filled, or at creation when it never waited', async () => {
    store.set('boardgamers-session', session)
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => [
        mockActiveGame({ _id: 'waited', createdAt: '2026-12-02T22:29:43.002Z', lastPlayerJoinedAt: '2026-12-03T19:43:07.549Z' }),
        mockActiveGame({ _id: 'direct', createdAt: '2026-12-04T16:01:32.237Z' }),
        mockActiveGame({ _id: 'undated' }),
      ] })
      .mockResolvedValueOnce({ ok: true, json: async () => [] })

    const games = await fetchBoardgamers('me@example.com', 'pw')
    const by = (id: string) => games.find(g => g.id === `boardgamers:${id}`)!
    expect(by('waited').startedAt).toBe('2026-12-03T19:43:07.549Z')
    expect(by('direct').startedAt).toBe('2026-12-04T16:01:32.237Z')
    expect(by('undated').startedAt).toBeUndefined()
  })

  it('reports myTurn and the deadline from my own currentPlayers entry', async () => {
    store.set('boardgamers-session', session)
    const game = mockActiveGame({ currentPlayers: [{ _id: MY_ID, deadline: '2026-10-28T00:00:00.000Z' }] })
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => [game] })

    const [result] = await fetchBoardgamers('me@example.com', 'pw')
    expect(result.myTurn).toBe(true)
    expect(result.currentPlayer).toBeUndefined()
    expect(result.deadlineAt).toBe('2026-10-28T00:00:00.000Z')
  })

  it('joins multiple simultaneous current players by name, excluding me', async () => {
    store.set('boardgamers-session', session)
    const game = mockActiveGame({
      currentPlayers: [{ _id: 'opponent-id', deadline: 'x' }, { _id: 'third-id', deadline: 'y' }],
    })
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => [game] })

    const [result] = await fetchBoardgamers('me@example.com', 'pw')
    expect(result.myTurn).toBe(false)
    expect(result.currentPlayer).toBe('Mouthbreather907, PlntCrvn')
  })

  it('reuses a cached session without logging in again', async () => {
    store.set('boardgamers-session', session)
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => [mockActiveGame()] })
      .mockResolvedValueOnce({ ok: true, json: async () => [] }) // the parallel status=open (pending lobbies) fetch

    await fetchBoardgamers('me@example.com', 'pw')
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining('/api/game/status/active'), expect.objectContaining({ headers: expect.objectContaining({ Cookie: session.cookie }) }))
  })

  it('drops a rejected cached session and logs in again', async () => {
    store.set('boardgamers-session', { cookie: 'refreshToken=stale', userId: MY_ID })
    mockFetch
      .mockRejectedValueOnce(new Error('network down')) // the stale-session status=active games fetch fails
      .mockRejectedValueOnce(new Error('network down')) // ...and so does its parallel status=open fetch
      .mockResolvedValueOnce({ ok: true, headers: { get: (h: string) => h === 'set-cookie' ? 'refreshToken=fresh; Path=/' : null }, text: async () => '{"location":"/"}' })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ _id: MY_ID }) })
      .mockResolvedValueOnce({ ok: true, json: async () => [mockActiveGame()] })
      .mockResolvedValueOnce({ ok: true, json: async () => [] }) // the parallel status=open fetch, post-login

    const games = await fetchBoardgamers('me@example.com', 'pw')
    expect(games).toHaveLength(1)
    expect(store.get('boardgamers-session')).toMatchObject({ cookie: 'refreshToken=fresh' })
  })

  it('throws when the login response carries an error redirect', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      headers: { get: () => null },
      text: async () => '{"type":"redirect","status":303,"location":"/login?error=wrong+password"}',
    })
    await expect(fetchBoardgamers('me@example.com', 'bad')).rejects.toThrow('wrong password')
  })

  it('includes an open lobby waiting for players, tagged pending', async () => {
    store.set('boardgamers-session', session)
    const openGame = {
      _id: 'Lobby-7777',
      players: [{ _id: MY_ID, name: 'Dycu', dropped: false, quit: false }],
      currentPlayers: [],
      game: { name: 'gaia-project' },
      status: 'open',
      lastMove: '2026-10-22T10:51:04.756Z',
    }
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => [] }) // status=active
      .mockResolvedValueOnce({ ok: true, json: async () => [openGame] }) // status=open

    const games = await fetchBoardgamers('me@example.com', 'pw')
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({ id: 'boardgamers:Lobby-7777', pending: true, myTurn: false })
  })

  it('does not break the active-games list when the open-lobbies fetch fails', async () => {
    store.set('boardgamers-session', session)
    mockFetch
      .mockResolvedValueOnce({ ok: true, json: async () => [mockActiveGame()] })
      .mockRejectedValueOnce(new Error('network down'))

    const games = await fetchBoardgamers('me@example.com', 'pw')
    expect(games).toHaveLength(1)
    expect(games[0].pending).toBeUndefined()
  })
})

describe('fetchFinishedBoardgamers', () => {
  it('maps ranking to a result and computes my final elo', async () => {
    store.set('boardgamers-session', session)
    const game = {
      _id: 'Steamy-fairy-2772',
      players: [
        { _id: MY_ID, name: 'Dycu', dropped: false, quit: false, score: 164, ranking: 1, elo: { delta: 6, initial: 334 } },
        { _id: 'opponent-id', name: 'Mouthbreather907', dropped: false, quit: false, score: 143, ranking: 2, elo: { delta: -6, initial: 192 } },
      ],
      currentPlayers: [],
      game: { name: 'gaia-project' },
      status: 'ended',
      lastMove: '2026-10-22T11:28:42.181Z',
      endedAt: '2026-10-22T11:28:42.181Z',
      cancelled: false,
    }
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => [game] })

    const [result] = await fetchFinishedBoardgamers('me@example.com', 'pw')
    expect(result).toMatchObject({
      id: 'boardgamers:Steamy-fairy-2772',
      gameName: 'Gaia Project',
      result: 'won',
      rank: 1,
      playerCount: 2,
      elo: 340,
      eloDelta: 6,
      opponents: [{ name: 'Mouthbreather907', rank: 2 }],
    })
  })

  it('reports a draw when tied for first place', async () => {
    store.set('boardgamers-session', session)
    const game = {
      _id: 'tied-game',
      players: [
        { _id: MY_ID, name: 'Dycu', dropped: false, quit: false, ranking: 1 },
        { _id: 'opponent-id', name: 'Opp', dropped: false, quit: false, ranking: 1 },
      ],
      currentPlayers: [],
      game: { name: 'container' },
      status: 'ended',
      lastMove: '2026-10-22T11:28:42.181Z',
      endedAt: '2026-10-22T11:28:42.181Z',
    }
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => [game] })

    const [result] = await fetchFinishedBoardgamers('me@example.com', 'pw')
    expect(result.result).toBe('draw')
  })

  it('excludes cancelled games', async () => {
    store.set('boardgamers-session', session)
    const game = {
      _id: 'cancelled-game',
      players: [{ _id: MY_ID, name: 'Dycu', dropped: false, quit: false, ranking: 1 }],
      currentPlayers: [],
      game: { name: 'outpost' },
      status: 'ended',
      lastMove: '2026-10-22T11:28:42.181Z',
      cancelled: true,
    }
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => [game] })

    const games = await fetchFinishedBoardgamers('me@example.com', 'pw')
    expect(games).toEqual([])
  })
})
