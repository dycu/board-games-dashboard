jest.mock('@vercel/kv', () => ({ kv: { get: jest.fn(), set: jest.fn(), del: jest.fn() } }))

import { kv } from '@vercel/kv'
import { fetchYucata, withYucataSession } from '@/lib/connectors/yucata'

const mockFetch = jest.fn()
global.fetch = mockFetch
const store = new Map<string, unknown>()

// Fixture matches the real /api/user/me/games/current response structure
const FIXTURE = {
  games: [
    {
      id: 101,
      gameIDName: 'brassbirmingham',
      gameName: 'Brass: Birmingham (Standard rules)',
      gameShortName: 'Brass: Birmingham',
      gameType: 99,
      userIsOnTurn: true,
      playerOnTurn: 42,
      lastMoveBy: 43,
      lastMoveOn: '2024-06-20T10:00:00.000Z',
      numPlayers: 3,
      players: [
        { playerID: 42, login: 'testuser', since: null, isOnVacation: false },
        { playerID: 43, login: 'alice', since: null, isOnVacation: false },
        { playerID: 44, login: 'bob', since: null, isOnVacation: false },
      ],
    },
    {
      id: 202,
      gameIDName: 'hive',
      gameName: 'Hive',
      gameShortName: 'Hive',
      gameType: 12,
      userIsOnTurn: false,
      playerOnTurn: 43,
      lastMoveBy: 42,
      lastMoveOn: '2024-06-24T10:00:00.000Z',
      numPlayers: 2,
      players: [
        { playerID: 42, login: 'testuser', since: null, isOnVacation: false },
        { playerID: 43, login: 'alice', since: null, isOnVacation: false },
      ],
    },
  ],
}

function setupHappyPath() {
  mockFetch
    .mockResolvedValueOnce({
      ok: true,
      headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' },
    })
    .mockResolvedValueOnce({
      ok: true,
      headers: { get: () => 'YucataAuth=xyz; Path=/' },
      json: async () => ({ success: true }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => FIXTURE,
    })
}

function wireKvMock() {
  store.clear()
  ;(kv.get as jest.Mock).mockImplementation(async (k: string) => store.get(k) ?? null)
  ;(kv.set as jest.Mock).mockImplementation(async (k: string, v: unknown) => { store.set(k, v); return 'OK' })
  ;(kv.del as jest.Mock).mockImplementation(async (k: string) => { store.delete(k); return 1 })
}

describe('fetchYucata', () => {
  beforeEach(() => {
    mockFetch.mockClear()
    wireKvMock()
  })

  it('returns Game[] from API response', async () => {
    setupHappyPath()
    const games = await fetchYucata('testuser', 'pass')
    expect(games).toHaveLength(2)
    expect(games[0]).toMatchObject({
      platform: 'yucata',
      id: expect.stringMatching(/^yucata:/),
      myTurn: expect.any(Boolean),
      gameUrl: expect.stringContaining('yucata.de'),
    })
  })

  it('uses GameShortName as gameName', async () => {
    setupHappyPath()
    const games = await fetchYucata('testuser', 'pass')
    expect(games[0].gameName).toBe('Brass: Birmingham')
    expect(games[1].gameName).toBe('Hive')
  })

  it('builds the game URL from the game id', async () => {
    setupHappyPath()
    const games = await fetchYucata('testuser', 'pass')
    expect(games[0].gameUrl).toBe('https://www.yucata.de/en/game/101')
  })

  it('correctly identifies whose turn it is using userIsOnTurn', async () => {
    setupHappyPath()
    const games = await fetchYucata('testuser', 'pass')
    const g1 = games.find(g => g.id === 'yucata:101')!
    expect(g1.myTurn).toBe(true)
    const g2 = games.find(g => g.id === 'yucata:202')!
    expect(g2.myTurn).toBe(false)
    expect(g2.currentPlayer).toBe('alice')
  })

  it('excludes the logged-in user from other players list', async () => {
    setupHappyPath()
    const games = await fetchYucata('testuser', 'pass')
    const g1 = games[0]
    expect(g1.players).toEqual(expect.arrayContaining(['alice', 'bob']))
    expect(g1.players).not.toContain('testuser')
  })

  it('includes a table waiting for more players (joined as someone else\'s invitee), tagged pending', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' } })
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'YucataAuth=xyz; Path=/' }, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => FIXTURE })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{
          id: 555,
          gameTypeName: 'Tiletum',
          numPlayers: 4,
          creationDate: '2026-06-20T10:00:00.000Z',
          players: [{ playerID: 42, login: 'testuser' }],
          invitedPlayers: [],
          creatorID: 42,
        }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => [] }) // .../sent: nothing self-created

    const games = await fetchYucata('testuser', 'pass')
    const pending = games.find(g => g.id === 'yucata:555')!
    expect(pending).toMatchObject({ pending: true, myTurn: false, gameName: 'Tiletum', currentPlayer: '1/4 joined — waiting for players' })
    expect(pending.players).toEqual([])
  })

  // The actual bug report this fixed: a table I created myself never once
  // showed up under .../waiting, no matter how long it sat short of
  // players — only .../sent ever lists it.
  it('includes a table I created myself, found only under .../sent, not .../waiting', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' } })
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'YucataAuth=xyz; Path=/' }, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => FIXTURE })
      .mockResolvedValueOnce({ ok: true, json: async () => [] }) // .../waiting: empty, as it was for the real reported table
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{
          id: 17198779,
          gameTypeName: 'Entropy',
          gameName: 'Entropy',
          numPlayers: 2,
          players: [],
          invitedPlayers: [],
          creatorID: 42,
          creationDate: '2026-11-22T19:57:14.02Z',
        }],
      })

    const games = await fetchYucata('testuser', 'pass')
    const pending = games.find(g => g.id === 'yucata:17198779')!
    expect(pending).toMatchObject({ pending: true, gameName: 'Entropy', currentPlayer: '0/2 joined — waiting for players' })
  })

  it('does not duplicate a table that shows up under both .../waiting and .../sent', async () => {
    const invite = {
      id: 555,
      gameTypeName: 'Tiletum',
      numPlayers: 4,
      creationDate: '2026-06-20T10:00:00.000Z',
      players: [{ playerID: 42, login: 'testuser' }],
      invitedPlayers: [],
      creatorID: 42,
    }
    mockFetch
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' } })
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'YucataAuth=xyz; Path=/' }, json: async () => ({ success: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => FIXTURE })
      .mockResolvedValueOnce({ ok: true, json: async () => [invite] })
      .mockResolvedValueOnce({ ok: true, json: async () => [invite] })

    const games = await fetchYucata('testuser', 'pass')
    expect(games.filter(g => g.id === 'yucata:555')).toHaveLength(1)
  })

  it('throws when login returns success:false', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' },
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => null },
        json: async () => ({ success: false }),
      })
    await expect(fetchYucata('bad', 'creds')).rejects.toThrow('Yucata login failed')
  })

  it('throws a distinct error when login requires additional verification', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' },
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: { get: () => null },
        json: async () => ({ success: true, verificationRequired: true }),
      })
    await expect(fetchYucata('testuser', 'pass')).rejects.toThrow('verification')
  })

  it('preserves every cookie when a response sets more than one (getSetCookie)', async () => {
    // fetch's headers.get('set-cookie') joins multiple cookies with ", ", which
    // is ambiguous with the comma inside a cookie's own Expires date. Node's
    // headers.getSetCookie() returns them as a proper array instead — make
    // sure we use it and don't silently drop the second cookie.
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => null,
          getSetCookie: () => ['ASP.NET_SessionId=abc; Path=/', 'lang=en; expires=Wed, 08-Sep-2027 00:00:00 GMT; Path=/'],
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        headers: {
          get: () => null,
          getSetCookie: () => ['ASP.NET_SessionId=renewed; Path=/', 'YucataAuth=xyz; Path=/'],
        },
        json: async () => ({ success: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => FIXTURE,
      })

    await fetchYucata('testuser', 'pass')

    const gamesCallHeaders = mockFetch.mock.calls[2][1].headers
    expect(gamesCallHeaders.Cookie).toContain('ASP.NET_SessionId=renewed')
    expect(gamesCallHeaders.Cookie).toContain('YucataAuth=xyz')
  })
})

describe('fetchFinishedYucata', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    wireKvMock()
  })

  // Matches the real /api/datatables/{userId}/ranking-details response structure
  const FINISHED_FIXTURE = {
    draw: 1,
    recordsTotal: 2,
    recordsFiltered: 2,
    data: [
      { gameId: 17029767, gameName: 'Tiletum', customGameName: 'Tiletum', finishedOn: '2026-09-22T12:14:54.503Z', finalPosition: 3 },
      { gameId: 16869689, gameName: 'Bruges', customGameName: '', finishedOn: '2026-08-08T01:12:29.247Z', finalPosition: 1 },
    ],
  }

  function setupLogin() {
    mockFetch
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'ASP.NET_SessionId=abc; Path=/' } })
      .mockResolvedValueOnce({ ok: true, headers: { get: () => 'YucataAuth=xyz; Path=/' }, json: async () => ({ success: true }) })
  }

  it('reads the user ID from the lobby page and returns FinishedGame[]', async () => {
    setupLogin()
    mockFetch
      .mockResolvedValueOnce({ ok: true, text: async () => "<script>\n        var UserID = '1031968';\n</script>" })
      .mockResolvedValueOnce({ ok: true, json: async () => FINISHED_FIXTURE })

    const { fetchFinishedYucata } = await import('@/lib/connectors/yucata')
    const games = await fetchFinishedYucata('testuser', 'pass')

    const [url, init] = mockFetch.mock.calls[3]
    expect(url).toBe('https://www.yucata.de/api/datatables/1031968/ranking-details')
    expect(init.method).toBe('POST')
    expect(init.headers.Cookie).toContain('YucataAuth=xyz')

    // An unbounded fromDate makes Yucata's own query take 30+s and then
    // fail with a 500 (confirmed in production) — bounding it is what
    // actually fixed the timeout, so this must never regress back to ''
    const body = JSON.parse(init.body)
    expect(body.fromDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(new Date(body.fromDate).getTime()).toBeLessThan(Date.now())

    expect(games).toHaveLength(2)
    expect(games[0]).toMatchObject({
      id: 'yucata:17029767',
      platform: 'yucata',
      gameName: 'Tiletum',
      gameUrl: 'https://www.yucata.de/en/game/17029767',
      completedAgo: expect.any(String),
    })
    expect(games[0].completedAt.toISOString()).toBe('2026-09-22T12:14:54.503Z')
    expect(games[1].gameName).toBe('Bruges') // falls back to gameName when customGameName is empty
    expect(games[1].gameType).toBe('Bruges')
  })

  it('keeps the real game as gameType when the table has a custom title', async () => {
    setupLogin()
    mockFetch
      .mockResolvedValueOnce({ ok: true, text: async () => "var UserID = '1';" })
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        data: [{ gameId: 1, gameName: 'Oracle of Delphi', customGameName: 'Oracle of Delphi - 12 Zeus Tiles - Beginner Map', finishedOn: '2026-08-08T01:12:29.247Z', finalPosition: 1 }],
      }) })

    const { fetchFinishedYucata } = await import('@/lib/connectors/yucata')
    const games = await fetchFinishedYucata('testuser', 'pass')
    expect(games[0].gameName).toBe('Oracle of Delphi - 12 Zeus Tiles - Beginner Map')
    expect(games[0].gameType).toBe('Oracle of Delphi')
  })

  it('throws when the lobby page has no user ID (not logged in)', async () => {
    setupLogin()
    mockFetch.mockResolvedValueOnce({ ok: true, text: async () => "var UserID = '';" })
    const { fetchFinishedYucata } = await import('@/lib/connectors/yucata')
    await expect(fetchFinishedYucata('testuser', 'pass')).rejects.toThrow('user ID')
  })

  it('throws on a non-OK finished games response', async () => {
    setupLogin()
    mockFetch
      .mockResolvedValueOnce({ ok: true, text: async () => "var UserID = '42';" })
      .mockResolvedValueOnce({ ok: false, status: 500 })
    const { fetchFinishedYucata } = await import('@/lib/connectors/yucata')
    await expect(fetchFinishedYucata('testuser', 'pass')).rejects.toThrow('HTTP 500')
  })
})

describe('withYucataSession', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    wireKvMock()
  })

  it('reuses a cached cookie jar instead of logging in again', async () => {
    store.set('yucata-session', { ASP: 'cached' })
    const result = await withYucataSession('u', 'p', async jar => jar)
    expect(result).toEqual({ ASP: 'cached' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('caches the jar from a fresh login for next time', async () => {
    setupHappyPath()
    await withYucataSession('testuser', 'pass', async () => {})
    expect(store.get('yucata-session')).toMatchObject({ 'ASP.NET_SessionId': 'abc', YucataAuth: 'xyz' })
  })

  it('drops a rejected cached jar and logs in fresh', async () => {
    store.set('yucata-session', { ASP: 'stale' })
    setupHappyPath()
    const fn = jest.fn()
      .mockRejectedValueOnce(new Error('Yucata user ID not found on lobby page'))
      .mockResolvedValueOnce('fresh result')
    const result = await withYucataSession('testuser', 'pass', fn)
    expect(result).toBe('fresh result')
    expect(fn).toHaveBeenNthCalledWith(1, { ASP: 'stale' })
    expect(fn).toHaveBeenNthCalledWith(2, expect.objectContaining({ 'ASP.NET_SessionId': 'abc' }))
    expect(store.get('yucata-session')).toMatchObject({ 'ASP.NET_SessionId': 'abc' })
  })

  it('skips the login dance on a warm fetchYucata call', async () => {
    store.set('yucata-session', { 'ASP.NET_SessionId': 'cached', YucataAuth: 'cached' })
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => FIXTURE })
    const games = await fetchYucata('testuser', 'pass')
    expect(games).toHaveLength(2)
    // games/current, plus the parallel waiting- and sent-invitations fetches
    // (no mocks queued for either here — each falls back to its own
    // empty-on-failure path)
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })
})
