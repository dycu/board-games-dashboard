import { enqueueFinished, markHandled, readQueue, ReviewGame } from '../afterGame'

const game = (id: string): ReviewGame => ({ id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, players: ['bob'] })

beforeEach(() => localStorage.clear())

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
