const hashes: Record<string, Record<string, unknown>> = {}
const lists: Record<string, unknown[]> = {}
const calls = { hgetall: 0, lrange: 0 }
jest.mock('@vercel/kv', () => ({
  kv: {
    hgetall: jest.fn(async (k: string) => { calls.hgetall++; return hashes[k] ?? null }),
    lrange: jest.fn(async (k: string) => { calls.lrange++; return lists[k] ?? [] }),
    hget: jest.fn(async (k: string, f: string) => hashes[k]?.[f] ?? null),
    hset: jest.fn(async (k: string, o: Record<string, unknown>) => { hashes[k] = { ...(hashes[k] ?? {}), ...o } }),
    hdel: jest.fn(async (k: string, ...f: string[]) => { for (const x of f) delete hashes[k]?.[x] }),
    rpush: jest.fn(async (k: string, ...v: unknown[]) => { lists[k] = [...(lists[k] ?? []), ...v] }),
    llen: jest.fn(async (k: string) => (lists[k] ?? []).length),
    ltrim: jest.fn(async () => {}),
    del: jest.fn(async (k: string) => { delete lists[k]; delete hashes[k] }),
    rpop: jest.fn(async () => {}),
  },
}))
import { getRankingMemo, setTier, addDuel } from '../store'

beforeEach(() => {
  for (const k of Object.keys(hashes)) delete hashes[k]
  for (const k of Object.keys(lists)) delete lists[k]
  calls.hgetall = 0; calls.lrange = 0
  jest.restoreAllMocks()
})

describe('getRankingMemo', () => {
  it('reads the database once however many ask within the minute', async () => {
    await getRankingMemo(true) // start from a clean memo
    calls.hgetall = 0; calls.lrange = 0
    await getRankingMemo(); await getRankingMemo(); await getRankingMemo()
    expect(calls.hgetall + calls.lrange).toBe(0) // all served from the memo of the fresh read
  })

  it('reads again when asked for fresh data, and once the minute has passed', async () => {
    await getRankingMemo(true)
    calls.hgetall = 0; calls.lrange = 0
    await getRankingMemo(true)
    expect(calls.hgetall).toBeGreaterThan(0)
    calls.hgetall = 0
    const now = jest.spyOn(Date, 'now')
    now.mockReturnValue(Date.now() + 61_000)
    await getRankingMemo()
    expect(calls.hgetall).toBeGreaterThan(0)
  })

  it('forgets at once when something is written here, so it is never stale on the instance that saved', async () => {
    const before = await getRankingMemo(true)
    expect(before.tiers).toEqual({})
    await setTier('bga:a', 'great')
    expect((await getRankingMemo()).tiers).toEqual({ 'bga:a': 'great' })
    await addDuel({ a: 'bga:a', b: 'bga:b', winner: 'bga:a' })
    expect((await getRankingMemo()).duels).toHaveLength(1)
  })
})
