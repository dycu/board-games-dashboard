/**
 * @jest-environment node
 */

const hides = { 'bga:1': 0 }
const hide = jest.fn(async () => {})
const restore = jest.fn(async () => {})
const getHides = jest.fn(async () => hides)
jest.mock('@/lib/reminders/store', () => ({
  getHides: (...a: unknown[]) => (getHides as jest.Mock)(...a),
  hide: (...a: unknown[]) => (hide as jest.Mock)(...a),
  restore: (...a: unknown[]) => (restore as jest.Mock)(...a),
}))
import { NextRequest } from 'next/server'
import { GET, POST } from '../route'

const post = (body: unknown) => POST(new NextRequest('http://x/api/reminders', { method: 'POST', body: JSON.stringify(body) }))
beforeEach(() => { hide.mockClear(); restore.mockClear(); getHides.mockClear() })
afterEach(() => { jest.restoreAllMocks() })

describe('/api/reminders', () => {
  it('returns the hides', async () => {
    expect(await (await GET()).json()).toEqual({ hides })
  })

  it('snooze sets until now+30d', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
    expect((await post({ action: 'snooze', key: 'bga:42' })).status).toBe(200)
    expect(hide).toHaveBeenCalledWith('bga:42', 1_000_000 + 30 * 864e5)
  })

  it('never hides for good and restore brings it back', async () => {
    expect((await post({ action: 'never', key: 'bgg:7' })).status).toBe(200)
    expect(hide).toHaveBeenCalledWith('bgg:7', 0)
    expect((await post({ action: 'restore', key: 'bgg:7' })).status).toBe(200)
    expect(restore).toHaveBeenCalledWith('bgg:7')
  })

  it('rejects unknown action and bad key with 400', async () => {
    for (const bad of [
      { action: 'nope', key: 'bga:1' }, { action: 'snooze' }, { action: 'snooze', key: 'bga' },
      { action: 'never', key: 'BGA:1' }, { action: 'restore', key: ':1' }, { action: 'snooze', key: 'bga:' }, { action: 'snooze', key: 5 },
    ]) expect((await post(bad)).status).toBe(400)
    expect((await POST(new NextRequest('http://x/api/reminders', { method: 'POST', body: 'nope' }))).status).toBe(400)
    expect(hide).not.toHaveBeenCalled()
    expect(restore).not.toHaveBeenCalled()
  })

  it('reports a store failure as 500', async () => {
    getHides.mockRejectedValueOnce(new Error('kv down'))
    const res = await GET()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'kv down' })
    hide.mockRejectedValueOnce(new Error('kv down'))
    expect((await post({ action: 'never', key: 'bga:1' })).status).toBe(500)
  })
})
