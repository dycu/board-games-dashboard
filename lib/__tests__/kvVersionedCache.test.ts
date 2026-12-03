const store: Record<string, unknown> = {}
const get = jest.fn(async (key: string) => (key in store ? store[key] : null))
const incr = jest.fn(async (key: string) => { store[key] = ((store[key] as number | undefined) ?? 0) + 1; return store[key] })
jest.mock('@vercel/kv', () => ({ kv: { get: (k: string) => get(k), incr: (k: string) => incr(k) } }))
import { versionedCache, MAX_AGE_MS } from '../kvVersionedCache'

const T0 = Date.UTC(2026, 11, 3, 12, 0, 0)
let data: { rows: Record<string, number> }
const load = jest.fn(async () => data)

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  data = { rows: { a: 1 } }
  get.mockClear(); incr.mockClear(); load.mockClear()
})

describe('versionedCache', () => {
  it('loads the data once while its version stays the same', async () => {
    const c = versionedCache('v', load)
    expect(await c.read(T0)).toEqual({ rows: { a: 1 } })
    expect(await c.read(T0 + 1000)).toEqual({ rows: { a: 1 } })
    expect(load).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledTimes(2) // only the tiny version counter, every time
  })

  it('loads again after a write, in this instance or another one', async () => {
    const reader = versionedCache('v', load)
    const writer = versionedCache('v', load) // another server instance
    await reader.read(T0)
    data = { rows: { a: 2 } }
    await writer.written()
    expect(await reader.read(T0 + 1000)).toEqual({ rows: { a: 2 } })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a copy is reloaded after MAX_AGE_MS even if the version did not change', async () => {
    const c = versionedCache('v', load)
    await c.read(T0)
    data = { rows: { a: 3 } } // written by something that does not bump the version
    expect(await c.read(T0 + MAX_AGE_MS - 1)).toEqual({ rows: { a: 1 } })
    expect(await c.read(T0 + MAX_AGE_MS)).toEqual({ rows: { a: 3 } })
  })

  it('remembers nothing when the version cannot be read', async () => {
    get.mockRejectedValue(new Error('KV down'))
    const c = versionedCache('v', load)
    await c.read(T0)
    await c.read(T0 + 1000)
    expect(load).toHaveBeenCalledTimes(2)
    get.mockReset(); get.mockImplementation(async (key: string) => (key in store ? store[key] : null))
  })

  it('each caller gets its own copy, so changing it does not change the next read', async () => {
    const c = versionedCache('v', load)
    const first = await c.read(T0)
    first.rows.a = 99
    expect(await c.read(T0 + 1000)).toEqual({ rows: { a: 1 } })
  })

  it('a failing version bump does not fail the write', async () => {
    incr.mockRejectedValueOnce(new Error('KV down'))
    await expect(versionedCache('v', load).written()).resolves.toBeUndefined()
  })
})
