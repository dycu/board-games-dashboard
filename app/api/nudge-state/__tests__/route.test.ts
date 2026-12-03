/**
 * @jest-environment node
 */

const state = { handled: ['bga:1'], off: null as boolean | null, wildcardDismissed: null as string | null }
const markHandled = jest.fn(async () => {})
const setOff = jest.fn(async () => {})
const setWildcardDismissed = jest.fn(async () => {})
jest.mock('@/lib/nudgeStateStore', () => ({
  getNudgeState: jest.fn(async () => state),
  markHandled: (...a: unknown[]) => (markHandled as jest.Mock)(...a),
  setOff: (...a: unknown[]) => (setOff as jest.Mock)(...a),
  setWildcardDismissed: (...a: unknown[]) => (setWildcardDismissed as jest.Mock)(...a),
}))
import { NextRequest } from 'next/server'
import { GET, POST } from '../route'

const post = (body: unknown) => POST(new NextRequest('http://x/api/nudge-state', { method: 'POST', body: JSON.stringify(body) }))
beforeEach(() => { markHandled.mockClear(); setOff.mockClear(); setWildcardDismissed.mockClear() })

describe('/api/nudge-state', () => {
  it('returns the state', async () => {
    expect(await (await GET()).json()).toEqual(state)
  })

  it('saves handled games, the switch and the wildcard day', async () => {
    expect((await post({ action: 'handled', ids: ['bga:2', 'bga:3'] })).status).toBe(200)
    expect(markHandled).toHaveBeenCalledWith(['bga:2', 'bga:3'])
    expect((await post({ action: 'off', off: true })).status).toBe(200)
    expect(setOff).toHaveBeenCalledWith(true)
    expect((await post({ action: 'wildcard', day: '2026-12-03' })).status).toBe(200)
    expect(setWildcardDismissed).toHaveBeenCalledWith('2026-12-03')
  })

  it('rejects what is not valid, and saves nothing', async () => {
    for (const bad of [
      { action: 'handled', ids: [] }, { action: 'handled', ids: ['#off'] }, { action: 'handled', ids: [1] },
      { action: 'handled', ids: Array.from({ length: 301 }, (_, i) => `bga:${i}`) },
      { action: 'off', off: 'yes' }, { action: 'wildcard', day: 'today' }, { action: 'nope' },
    ]) expect((await post(bad)).status).toBe(400)
    expect(markHandled).not.toHaveBeenCalled()
    expect(setOff).not.toHaveBeenCalled()
    expect(setWildcardDismissed).not.toHaveBeenCalled()
  })

  it('rejects a body that is not JSON', async () => {
    expect((await POST(new NextRequest('http://x/api/nudge-state', { method: 'POST', body: 'nope' }))).status).toBe(400)
  })
})
