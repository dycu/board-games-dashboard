/**
 * @jest-environment node
 */
const getRanking = jest.fn(async () => ({ tiers: { a: 'great' }, duels: [], dismissed: {}, reactions: {}, tierLog: [] }))
const getRankingMemo = jest.fn(async (_fresh?: boolean) => ({ tiers: { a: 'great', b: 'great' }, duels: [{ a: 'a', b: 'b', winner: 'a', w: 1, ref: 'bga:9' }], dismissed: {}, reactions: {}, tierLog: [] }))
const getReactions = jest.fn(async () => ({ 'bga:1': '++' }))
const setReaction = jest.fn<Promise<{ total: number }>, unknown[]>(async () => ({ total: 1 }))
jest.mock('@/lib/ranking/store', () => ({
  getRanking: () => getRanking(),
  getRankingMemo: (f?: boolean) => getRankingMemo(f),
  getReactions: () => getReactions(),
  isTier: (v: unknown) => ['top', 'great', 'good', 'okay'].includes(v as string),
  setReaction: (...a: unknown[]) => setReaction(...a), setTier: jest.fn(), setDismissed: jest.fn(), addDuel: jest.fn(), addDuels: jest.fn(), undoDuels: jest.fn(), resetGame: jest.fn(),
}))
import { NextRequest } from 'next/server'
import { GET, POST } from '../route'

const get = (qs = '') => GET(new NextRequest(`http://x/api/ranking${qs}`))
beforeEach(() => { getRanking.mockClear(); getRankingMemo.mockClear(); getReactions.mockClear() })

describe('GET /api/ranking', () => {
  it('returns the whole ranking by default', async () => {
    expect(await (await get()).json()).toMatchObject({ tiers: { a: 'great' } })
    expect(getRankingMemo).not.toHaveBeenCalled()
  })

  it('?only=reactions returns just the ratings, without reading the ranking', async () => {
    expect(await (await get('?only=reactions')).json()).toEqual({ reactions: { 'bga:1': '++' } })
    expect(getRanking).not.toHaveBeenCalled()
  })

  it('?only=attention returns a few numbers, worked out from the memoised ranking', async () => {
    const json = await (await get('?only=attention')).json()
    expect(json.recheck).toEqual(['a']) // the nudged game still waits to be re-placed
    expect(Object.keys(json).sort()).toEqual(['recheck', 'thin', 'total'])
    expect(getRankingMemo).toHaveBeenCalledWith(false)
    expect(getRanking).not.toHaveBeenCalled()
  })

  it('?fresh=1 skips the memo', async () => {
    await get('?only=attention&fresh=1')
    expect(getRankingMemo).toHaveBeenCalledWith(true)
  })
})

describe('POST /api/ranking reaction', () => {
  const post = (body: unknown) => POST(new NextRequest('http://x/api/ranking', { method: 'POST', body: JSON.stringify(body) }))
  beforeEach(() => setReaction.mockClear())

  it('accepts = (as expected)', async () => {
    const res = await post({ action: 'reaction', ref: 'bga:1', key: 'bga:azul', reaction: '=' })
    expect(res.status).toBe(200)
    expect(setReaction).toHaveBeenCalledWith('bga:1', 'bga:azul', '=')
  })

  it('rejects an unknown reaction, naming = among the allowed ones', async () => {
    const res = await post({ action: 'reaction', ref: 'bga:1', key: 'bga:azul', reaction: '~' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('=')
    expect(setReaction).not.toHaveBeenCalled()
  })
})
