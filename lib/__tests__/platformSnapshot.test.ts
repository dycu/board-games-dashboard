const store: Record<string, Record<string, unknown>> = {}
const hmget = jest.fn(async (key: string, ...fields: string[]) => {
  const h = store[key]
  if (!h) return null
  const out: Record<string, unknown> = {}
  for (const f of fields) if (f in h) out[f] = h[f]
  return Object.keys(out).length ? out : null
})
const hset = jest.fn(async (key: string, fields: Record<string, unknown>) => { store[key] = { ...(store[key] ?? {}), ...fields } })
const hgetall = jest.fn(async (key: string) => store[key] ?? null)
jest.mock('@vercel/kv', () => ({ kv: { hmget: (...a: [string, ...string[]]) => hmget(...a), hset: (...a: [string, Record<string, unknown>]) => hset(...a), hgetall: (k: string) => hgetall(k) } }))
import { platformSnapshot, REFRESH_AFTER_MS, MEMO_MS } from '../platformSnapshot'

let snap = platformSnapshot<{ id: string }>('test:snapshot')
const T0 = Date.UTC(2026, 11, 3, 12, 0, 0)

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  hmget.mockClear(); hset.mockClear(); hgetall.mockClear(); jest.restoreAllMocks()
  snap = platformSnapshot<{ id: string }>('test:snapshot') // a fresh instance: it remembers nothing of the database it had before
})

describe('platformSnapshot', () => {
  it('is empty before anything was saved', async () => {
    expect(await snap.get()).toEqual({ items: [], fetchedAt: null })
  })

  it('saves every platform of a fetch with one read and one write', async () => {
    await snap.saveMany({ bga: [{ id: 'b1' }, { id: 'b2' }], yucata: [{ id: 'y1' }], rally: [] }, T0)
    expect(hmget).toHaveBeenCalledTimes(1)
    expect(hset).toHaveBeenCalledTimes(1)
    expect((await snap.get()).items.map(i => i.id).sort()).toEqual(['b1', 'b2', 'y1'])
  })

  it('does not write again when nothing changed, nor refresh for a while', async () => {
    await snap.saveMany({ bga: [{ id: 'b1' }] }, T0)
    hset.mockClear()
    await snap.saveMany({ bga: [{ id: 'b1' }] }, T0 + 60_000)
    expect(hset).not.toHaveBeenCalled()
  })

  it('writes when the data changed, and only the platforms that changed', async () => {
    await snap.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0)
    hset.mockClear()
    await snap.saveMany({ bga: [{ id: 'b1' }, { id: 'b2' }], yucata: [{ id: 'y1' }] }, T0 + 60_000)
    expect(hset).toHaveBeenCalledTimes(1)
    const fields = Object.keys(hset.mock.calls[0][1])
    expect(fields).toContain('bga')
    expect(fields).not.toContain('yucata')
    expect((await snap.get()).items.map(i => i.id).sort()).toEqual(['b1', 'b2', 'y1'])
  })

  it('refreshes unchanged data after a while, so the "last fetched" time stays roughly right', async () => {
    await snap.saveMany({ bga: [{ id: 'b1' }] }, T0)
    hset.mockClear()
    await snap.saveMany({ bga: [{ id: 'b1' }] }, T0 + REFRESH_AFTER_MS + 1000)
    expect(hset).toHaveBeenCalledTimes(1)
    expect((await snap.get()).fetchedAt).toBe(new Date(T0 + REFRESH_AFTER_MS + 1000).toISOString())
  })

  it('keeps a platform that is not in this fetch (it failed that round), and never lists the digests as games', async () => {
    await snap.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0)
    await snap.saveMany({ bga: [] }, T0 + 60_000) // only bga fetched now, and it is empty
    expect((await snap.get()).items.map(i => i.id)).toEqual(['y1'])
  })

  it('does nothing for a fetch that returned no platform', async () => {
    await snap.saveMany({}, T0)
    expect(hmget).not.toHaveBeenCalled()
    expect(hset).not.toHaveBeenCalled()
  })

  describe('reading', () => {
    it('reads the database once, however many requests ask within the memo time', async () => {
      const fresh = platformSnapshot<{ id: string }>('test:memo')
      await fresh.saveMany({ bga: [{ id: 'b1' }] }, T0)
      hgetall.mockClear()
      await fresh.get(); await fresh.get(); await fresh.get()
      expect(hgetall).toHaveBeenCalledTimes(1)
    })

    it('reads again once the memo time has passed', async () => {
      const fresh = platformSnapshot<{ id: string }>('test:memo2')
      await fresh.saveMany({ bga: [{ id: 'b1' }] }, T0)
      hgetall.mockClear()
      const now = jest.spyOn(Date, 'now')
      now.mockReturnValue(T0)
      await fresh.get()
      now.mockReturnValue(T0 + MEMO_MS + 1000)
      await fresh.get()
      expect(hgetall).toHaveBeenCalledTimes(2)
    })

    it('forgets what it read as soon as this instance saves something new', async () => {
      const fresh = platformSnapshot<{ id: string }>('test:memo3')
      await fresh.saveMany({ bga: [{ id: 'b1' }] }, T0)
      expect((await fresh.get()).items).toHaveLength(1)
      await fresh.saveMany({ bga: [{ id: 'b1' }, { id: 'b2' }] }, T0 + 1000)
      expect((await fresh.get()).items).toHaveLength(2)
    })
  })

  describe('what this instance remembers', () => {
    it('does not touch the database at all when it just saved the same data', async () => {
      const mine = platformSnapshot<{ id: string }>('test:remember')
      await mine.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0)
      hmget.mockClear(); hset.mockClear()
      await mine.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0 + 60_000)
      await mine.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0 + 120_000)
      expect(hmget).not.toHaveBeenCalled()
      expect(hset).not.toHaveBeenCalled()
    })

    it('looks only at the platforms that changed', async () => {
      const mine = platformSnapshot<{ id: string }>('test:remember2')
      await mine.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0)
      hmget.mockClear(); hset.mockClear()
      await mine.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }, { id: 'y2' }] }, T0 + 60_000)
      expect(hmget).toHaveBeenCalledTimes(1)
      expect(hmget.mock.calls[0].slice(1)).toEqual(['yucata#digest'])
      expect(Object.keys(hset.mock.calls[0][1])).toEqual(['yucata', 'yucata#digest'])
    })

    it('still refreshes after the refresh time, even with nothing changed', async () => {
      const mine = platformSnapshot<{ id: string }>('test:remember3')
      await mine.saveMany({ bga: [{ id: 'b1' }] }, T0)
      hset.mockClear()
      await mine.saveMany({ bga: [{ id: 'b1' }] }, T0 + REFRESH_AFTER_MS + 1000)
      expect(hset).toHaveBeenCalledTimes(1)
    })
  })

  describe('onChange', () => {
    it('reports what a platform held before and what it holds now, only for platforms that changed', async () => {
      await snap.saveMany({ bga: [{ id: 'b1' }], yucata: [{ id: 'y1' }] }, T0)
      const onChange = jest.fn(async () => {})
      await snap.saveMany({ bga: [{ id: 'b1' }, { id: 'b2' }], yucata: [{ id: 'y1' }] }, T0 + 60_000, onChange)
      expect(onChange).toHaveBeenCalledTimes(1)
      const changes = (onChange.mock.calls[0] as unknown as [{ platform: string; previous: unknown; next: unknown }[]])[0]
      expect(changes).toHaveLength(1)
      expect(changes[0]).toMatchObject({ platform: 'bga', previous: [{ id: 'b1' }], next: [{ id: 'b1' }, { id: 'b2' }] })
    })

    it('reports a platform with nothing saved before as having no previous data', async () => {
      const onChange = jest.fn(async () => {})
      await snap.saveMany({ bga: [{ id: 'b1' }] }, T0, onChange)
      const changes = (onChange.mock.calls[0] as unknown as [{ previous: unknown }[]])[0]
      expect(changes[0].previous).toBeNull()
    })

    it('does not report, nor read the old data, when the data is only refreshed unchanged', async () => {
      await snap.saveMany({ bga: [{ id: 'b1' }] }, T0)
      hmget.mockClear()
      const onChange = jest.fn(async () => {})
      await snap.saveMany({ bga: [{ id: 'b1' }] }, T0 + REFRESH_AFTER_MS + 1, onChange)
      expect(onChange).not.toHaveBeenCalled()
      expect(hmget).toHaveBeenCalledTimes(1) // only the digests
    })
  })
})
