const db = new Map<string, unknown>()
const hash = (k: string) => (db.get(k) as Record<string, unknown> | undefined) ?? null
const mockKv = {
  hgetall: jest.fn(async (k: string) => { const h = hash(k); return h && Object.keys(h).length ? { ...h } : null }),
  hget: jest.fn(async (k: string, f: string) => hash(k)?.[f] ?? null),
  hset: jest.fn(async (k: string, v: Record<string, unknown>) => { db.set(k, { ...(hash(k) ?? {}), ...v }) }),
  hdel: jest.fn(async (k: string, ...fs: string[]) => { const h = { ...(hash(k) ?? {}) }; fs.forEach(f => delete h[f]); db.set(k, h) }),
  hincrby: jest.fn(async (k: string, f: string, n: number) => { const h = { ...(hash(k) ?? {}) }; h[f] = (Number(h[f]) || 0) + n; db.set(k, h); return h[f] }),
  get: jest.fn(async (k: string) => db.get(k) ?? null),
  set: jest.fn(async (k: string, v: unknown, opts?: { nx?: boolean }) => {
    if (opts?.nx && db.has(k)) return null
    db.set(k, v)
    return 'OK'
  }),
}
jest.mock('@vercel/kv', () => ({ get kv() { return mockKv } }))

import { loadTrack, trackKey, MIGRATED } from '../store'
import { attachMoveCounts } from '../../moveCounts/track'
import { attachOpponentTracking } from '../../opponents/track'
import { attachPerPlayerMoveCounts } from '../../perPlayerMoves/track'
import { getOpponents, setTags } from '../../opponents/store'
import { Game } from '../../types'

const seedOld = () => {
  db.set('movecounts:v1:obg', { 'obg:1': { myTurn: true, todayDate: '2026-12-03', todayCount: 2 } })
  db.set('responsetimewatch:v1:obg', { 'obg:1': { myTurn: true, since: 100 } })
  db.set('pptrack-watch:v1:obg', { 'obg:1': { myTurn: true } })
  db.set('opponents:v1:obg', { Alice: { tags: ['fast'], responseSamples: [60] }, 'Bob|x': { tags: [], responseSamples: [] } })
}

beforeEach(() => {
  db.clear()
  jest.clearAllMocks()
  jest.useFakeTimers({ doNotFake: ['setTimeout'] }).setSystemTime(new Date('2026-12-03T12:00:00Z'))
})
afterEach(() => jest.useRealTimers())

describe('shared tracking hash', () => {
  it('copies the four old keys over once, and leaves them in place', async () => {
    seedOld()
    const state = await loadTrack('obg')
    expect(state.moveCounts).toEqual({ 'obg:1': { myTurn: true, todayDate: '2026-12-03', todayCount: 2 } })
    expect(state.responseWatch).toEqual({ 'obg:1': { myTurn: true, since: 100 } })
    expect(state.perPlayerWatch).toEqual({ 'obg:1': { myTurn: true } })
    expect(state.opponents).toEqual({ Alice: { tags: ['fast'], responseSamples: [60] }, 'Bob|x': { tags: [], responseSamples: [] } })
    expect(db.get('opponents:v1:obg')).toBeDefined()

    mockKv.hgetall.mockClear()
    expect(await loadTrack('obg')).toEqual(state)
    expect(mockKv.hgetall).toHaveBeenCalledTimes(1) // one read, the old keys are not read again
  })

  it('a platform with nothing tracked yet gets an empty, marked hash', async () => {
    expect(await loadTrack('rally')).toEqual({ moveCounts: {}, responseWatch: {}, perPlayerWatch: {}, opponents: {} })
    expect(hash(trackKey('rally'))).toHaveProperty(MIGRATED)
  })

  it('only one request copies; another waits for it and writes nothing', async () => {
    seedOld()
    db.set('track:v2:obg:migrating', 1) // someone else holds the lock
    const waiting = loadTrack('obg')
    setTimeout(() => db.set(trackKey('obg'), { [MIGRATED]: 1, 'o|Alice': { tags: ['x'], responseSamples: [] } }), 300)
    expect((await waiting).opponents).toEqual({ Alice: { tags: ['x'], responseSamples: [] } })
    expect(mockKv.hset).not.toHaveBeenCalled()
  })

  it('gives up (like a database error) if the copy never finishes', async () => {
    db.set('track:v2:obg:migrating', 1)
    await expect(loadTrack('obg')).rejects.toThrow()
  }, 10_000)

  it('the opponents API keeps working on the shared hash', async () => {
    seedOld()
    await setTags('obg', 'Alice', ['slow'])
    expect((await getOpponents('obg')).Alice).toEqual({ tags: ['slow'], responseSamples: [60] })
  })
})

describe('one read for all three trackers', () => {
  const games: Game[] = [
    { id: 'obg:1', platform: 'obg', gameName: 'g1', myTurn: false, lastMoveAt: new Date(), lastMoveAgo: '', urgent: false, gameUrl: '', platformUrl: '', players: ['Alice'], currentPlayer: 'Alice' },
    { id: 'obg:2', platform: 'obg', gameName: 'g2', myTurn: true, lastMoveAt: new Date(), lastMoveAgo: '', urgent: false, gameUrl: '', platformUrl: '', players: ['Alice'], playerAvatars: { Alice: 'https://a/img.png' } },
  ]

  async function run(shared: boolean) {
    db.clear()
    seedOld()
    await loadTrack('obg') // already moved, so both runs start from the same hash
    const track = shared ? await loadTrack('obg') : undefined
    let out = await attachMoveCounts('obg', games, track)
    out = await attachOpponentTracking('obg', out, track)
    out = await attachPerPlayerMoveCounts('obg', out, track)
    return { out, stored: JSON.parse(JSON.stringify(Object.fromEntries(db))) }
  }

  it('gives the same games and stores the same data as each reading its own', async () => {
    const separate = await run(false)
    const shared = await run(true)
    expect(shared.out).toEqual(separate.out)
    expect(shared.stored).toEqual(separate.stored)
    expect(separate.out[0].moveCountToday).toBe(3) // the move on obg:1 was counted
  })
})
