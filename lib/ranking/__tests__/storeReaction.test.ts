const hashes: Record<string, Record<string, unknown>> = {}
const lists: Record<string, unknown[]> = {}
jest.mock('@vercel/kv', () => ({
  kv: {
    hgetall: jest.fn(async (k: string) => hashes[k] ?? null),
    lrange: jest.fn(async (k: string) => lists[k] ?? []),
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
import { getRanking, getReactions, setReaction, setTier, addDuel } from '../store'

beforeEach(async () => {
  for (const k of Object.keys(hashes)) delete hashes[k]
  for (const k of Object.keys(lists)) delete lists[k]
  // inside "great", a > b > c
  for (const k of ['a', 'b', 'c']) await setTier(k, 'great')
  await addDuel({ a: 'a', b: 'b', winner: 'a' })
  await addDuel({ a: 'b', b: 'c', winner: 'b' })
})

describe('setReaction with = (as expected)', () => {
  it('marks the play as rated without adding a duel or a tier', async () => {
    const before = await getRanking()
    const result = await setReaction('bga:1', 'b', '=')
    const after = await getRanking()
    expect(await getReactions()).toEqual({ 'bga:1': '=' })
    expect(after.duels).toEqual(before.duels)
    expect(after.tiers).toEqual(before.tiers)
    expect(result.tier).toBeUndefined()
    expect(result.after).toEqual(result.before)
  })

  it('takes back the nudge given earlier after the same play', async () => {
    await setReaction('bga:1', 'c', '+')
    expect((await getRanking()).duels.some(d => d.ref === 'bga:1')).toBe(true)
    await setReaction('bga:1', 'c', '=')
    const { duels } = await getRanking()
    expect(duels.some(d => d.ref === 'bga:1')).toBe(false)
    expect(duels).toHaveLength(2)
    expect(await getReactions()).toEqual({ 'bga:1': '=' })
  })

  it('gives a game with no tier none', async () => {
    const result = await setReaction('bga:2', 'x', '=')
    expect((await getRanking()).tiers.x).toBeUndefined()
    expect(result.tier).toBeUndefined()
    expect(await getReactions()).toEqual({ 'bga:2': '=' })
  })
})
