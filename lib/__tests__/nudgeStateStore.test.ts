const store: Record<string, Record<string, unknown>> = {}
const hdel = jest.fn(async (key: string, ...fields: string[]) => { for (const f of fields) delete store[key]?.[f] })
jest.mock('@vercel/kv', () => ({
  kv: {
    hgetall: jest.fn(async (key: string) => store[key] ?? null),
    hset: jest.fn(async (key: string, fields: Record<string, unknown>) => { store[key] = { ...(store[key] ?? {}), ...fields } }),
    hdel: (...a: [string, ...string[]]) => hdel(...a),
  },
}))
import { getNudgeState, markHandled, setOff, setWildcardDismissed, HANDLED_KEEP } from '../nudgeStateStore'

beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; hdel.mockClear() })

describe('nudge state', () => {
  it('is empty and "never set" before anything', async () => {
    expect(await getNudgeState()).toEqual({ handled: [], off: null, wildcardDismissed: null })
  })

  it('remembers handled games oldest first, the on/off switch and the wildcard day', async () => {
    await markHandled(['bga:1', 'bga:2'], 1000)
    await markHandled(['bga:3'], 5000)
    await setOff(true)
    await setWildcardDismissed('2026-12-03')
    expect(await getNudgeState()).toEqual({ handled: ['bga:1', 'bga:2', 'bga:3'], off: true, wildcardDismissed: '2026-12-03' })
    await setOff(false)
    expect((await getNudgeState()).off).toBe(false) // explicitly switched back on is not "never set"
  })

  it('marking the same game again just refreshes it, and nothing at all does nothing', async () => {
    await markHandled(['bga:1'], 1000)
    await markHandled(['bga:1'], 9000)
    await markHandled([])
    expect((await getNudgeState()).handled).toEqual(['bga:1'])
  })

  it('drops the oldest handled games once there are far too many', async () => {
    const ids = Array.from({ length: HANDLED_KEEP * 2 + 10 }, (_, i) => `bga:${i}`)
    await markHandled(ids, 1000)
    const state = await getNudgeState()
    expect(state.handled).toHaveLength(HANDLED_KEEP)
    expect(state.handled[state.handled.length - 1]).toBe(ids[ids.length - 1])
    expect(hdel).toHaveBeenCalledTimes(1)
  })
})
