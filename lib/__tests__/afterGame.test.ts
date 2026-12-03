import { enqueueFinished, markHandled, markAllHandled, readQueue, isOffered, setOffered, syncAfterGame, QUEUE_MAX_AGE_MS, ReviewGame } from '../afterGame'

const game = (id: string): ReviewGame => ({ id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, players: ['bob'] })

let serverState: { handled: string[]; off: boolean | null; wildcardDismissed: string | null }
let posts: Record<string, unknown>[]
beforeEach(() => {
  localStorage.clear()
  serverState = { handled: [], off: null, wildcardDismissed: null }
  posts = []
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') { posts.push(JSON.parse(String(init.body))); return { ok: true, json: async () => ({ ok: true }) } }
    return { ok: true, json: async () => serverState }
  }) as unknown as typeof fetch
})

describe('after-game queue', () => {
  it('queues newly ended games once', () => {
    enqueueFinished([game('bga:1'), game('bga:2')])
    expect(enqueueFinished([game('bga:2'), game('bga:3')]).map(g => g.id)).toEqual(['bga:1', 'bga:2', 'bga:3'])
    expect(readQueue()).toHaveLength(3)
  })

  it('a handled game leaves the queue and is never queued again', () => {
    enqueueFinished([game('bga:1'), game('bga:2')])
    expect(markHandled('bga:1').map(g => g.id)).toEqual(['bga:2'])
    expect(enqueueFinished([game('bga:1')]).map(g => g.id)).toEqual(['bga:2'])
  })

  it('keeps only the most recent games when many pile up', () => {
    const many = Array.from({ length: 15 }, (_, i) => game(`bga:${i}`))
    const q = enqueueFinished(many)
    expect(q).toHaveLength(10)
    expect(q[9].id).toBe('bga:14')
  })
})

describe('after-game queue housekeeping', () => {
  it('lets a game nobody rated expire after a day', () => {
    enqueueFinished([game('bga:1')])
    expect(readQueue(Date.now() + QUEUE_MAX_AGE_MS - 1000).map(g => g.id)).toEqual(['bga:1'])
    expect(readQueue(Date.now() + QUEUE_MAX_AGE_MS + 1000)).toEqual([])
    expect(readQueue()).toEqual([]) // and it stays gone
  })

  it('dismisses everything at once, and none of it comes back', () => {
    enqueueFinished([game('bga:1'), game('bga:2'), game('bga:3')])
    expect(markAllHandled()).toEqual([])
    expect(readQueue()).toEqual([])
    expect(enqueueFinished([game('bga:2')])).toEqual([])
  })

  it('can be turned off and back on, per device', () => {
    expect(isOffered()).toBe(true)
    setOffered(false)
    expect(isOffered()).toBe(false)
    setOffered(true)
    expect(isOffered()).toBe(true)
  })
})

describe('after-game state shared between devices', () => {
  it('tells the server what was handled and switched off', () => {
    enqueueFinished([game('bga:1'), game('bga:2'), game('bga:3')])
    markHandled('bga:1')
    markAllHandled()
    setOffered(false)
    expect(posts).toEqual([
      { action: 'handled', ids: ['bga:1'] },
      { action: 'handled', ids: ['bga:2', 'bga:3'] },
      { action: 'off', off: true },
    ])
  })

  it('a game handled on another device leaves this one\'s queue, and is not queued again', async () => {
    enqueueFinished([game('bga:1'), game('bga:2')])
    serverState.handled = ['bga:1']
    const synced = await syncAfterGame()
    expect(synced!.queue.map(g => g.id)).toEqual(['bga:2'])
    expect(enqueueFinished([game('bga:1')]).map(g => g.id)).toEqual(['bga:2'])
  })

  it('tells the server about games only this device handled', async () => {
    markHandled('bga:7')
    posts = []
    serverState.handled = ['bga:1']
    await syncAfterGame()
    expect(posts).toEqual([{ action: 'handled', ids: ['bga:7'] }])
  })

  it('takes the server\'s on/off switch once it has one', async () => {
    expect(isOffered()).toBe(true)
    serverState.off = true
    expect((await syncAfterGame())!.offered).toBe(false)
    expect(isOffered()).toBe(false)
    serverState.off = false
    expect((await syncAfterGame())!.offered).toBe(true)
    expect(isOffered()).toBe(true)
  })

  it('keeps this device\'s "stop asking" when the server never heard of one, and tells it', async () => {
    setOffered(false)
    posts = []
    serverState.off = null
    expect((await syncAfterGame())!.offered).toBe(false)
    expect(posts).toEqual([{ action: 'off', off: true }])
  })

  it('leaves the local copy alone when the server can\'t be reached', async () => {
    enqueueFinished([game('bga:1')])
    global.fetch = jest.fn(async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect(await syncAfterGame()).toBeNull()
    expect(readQueue()).toHaveLength(1)
  })
})
