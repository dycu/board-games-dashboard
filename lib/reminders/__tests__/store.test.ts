const store: Record<string, Record<string, unknown>> = {}
const hdel = jest.fn(async (key: string, ...fields: string[]) => { for (const f of fields) delete store[key]?.[f] })
jest.mock('@vercel/kv', () => ({
  kv: {
    hgetall: jest.fn(async (key: string) => store[key] ?? null),
    hset: jest.fn(async (key: string, fields: Record<string, unknown>) => { store[key] = { ...(store[key] ?? {}), ...fields } }),
    hdel: (...a: [string, ...string[]]) => hdel(...a),
  },
}))
import { getHides, hide, restore } from '../store'

beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; hdel.mockClear() })

describe('reminder hides', () => {
  it('empty before anything', async () => {
    expect(await getHides()).toEqual({})
  })

  it('never stores 0 and snooze stores the until time', async () => {
    await hide('bga:1', 0)
    await hide('bgg:2', 5000)
    expect(await getHides(1000)).toEqual({ 'bga:1': 0, 'bgg:2': 5000 })
    expect(store['reminders:v1']).toEqual({ 'bga:1': 0, 'bgg:2': 5000 })
  })

  it('restore removes the field', async () => {
    await hide('bga:1', 0)
    await restore('bga:1')
    expect(await getHides()).toEqual({})
  })

  it('expired snoozes are dropped on read', async () => {
    await hide('bga:1', 0)
    await hide('bga:2', 1000)
    await hide('bga:3', 9000)
    expect(await getHides(5000)).toEqual({ 'bga:1': 0, 'bga:3': 9000 })
    expect(hdel).toHaveBeenCalledWith('reminders:v1', 'bga:2')
    expect(store['reminders:v1']).toEqual({ 'bga:1': 0, 'bga:3': 9000 })
    hdel.mockClear()
    await getHides(5000)
    expect(hdel).not.toHaveBeenCalled() // nothing expired, nothing to delete
  })
})
