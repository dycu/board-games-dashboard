const store: Record<string, Record<string, unknown>> = {}
jest.mock('@vercel/kv', () => ({
  kv: {
    hmget: jest.fn(async (key: string, ...fields: string[]) => {
      const h = store[key]; if (!h) return null
      const out: Record<string, unknown> = {}; for (const f of fields) if (f in h) out[f] = h[f]
      return Object.keys(out).length ? out : null
    }),
    hset: jest.fn(async (key: string, fields: Record<string, unknown>) => { store[key] = { ...(store[key] ?? {}), ...fields } }),
    hgetall: jest.fn(async (key: string) => store[key] ?? null),
  },
}))
import { saveSnapshots, getSnapshot } from '../snapshot'
import type { FinishedGame } from '../../types'

const g = (id: string, platform: FinishedGame['platform']): FinishedGame => ({ id, platform, gameName: 'X', completedAt: new Date('2026-01-01T00:00:00Z'), completedAgo: '', gameUrl: 'u' })

beforeEach(() => { for (const k of Object.keys(store)) delete store[k] })

describe('finished games snapshot', () => {
  it('is empty before anything was fetched', async () => {
    expect(await getSnapshot()).toEqual({ games: [], fetchedAt: null })
  })

  it('keeps each platform on its own, so a platform that failed keeps its earlier games', async () => {
    await saveSnapshots({ bga: [g('bga:1', 'bga'), g('bga:2', 'bga')], yucata: [g('y:1', 'yucata')] })
    expect((await getSnapshot()).games.map(x => x.id).sort()).toEqual(['bga:1', 'bga:2', 'y:1'])
    // a later fetch of bga alone replaces only bga
    await saveSnapshots({ bga: [g('bga:3', 'bga')] })
    expect((await getSnapshot()).games.map(x => x.id).sort()).toEqual(['bga:3', 'y:1'])
  })

  it('reports when it was last refreshed', async () => {
    await saveSnapshots({ bga: [g('bga:1', 'bga')] })
    expect((await getSnapshot()).fetchedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
  })
})
