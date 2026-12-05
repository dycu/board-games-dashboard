import { startedBetween, MAX_GAP_MS } from '../diff'
import type { Game } from '../../types'

const game = (id: string, over: Partial<Game> = {}): Game => ({
  id, platform: 'bga', gameName: `Game ${id}`, myTurn: false, lastMoveAt: new Date(), lastMoveAgo: '', urgent: false,
  gameUrl: `https://x/${id}`, platformUrl: 'https://x', players: [], ...over,
})
const AT = '2026-12-05T10:00:00.000Z'

describe('startedBetween', () => {
  it('reports a lobby that is now running, as one that was waiting', () => {
    const started = startedBetween([{ id: 'a', pending: true }], [game('a')], AT)
    expect(started).toEqual([expect.objectContaining({ id: 'a', platform: 'bga', gameName: 'Game a', gameUrl: 'https://x/a', at: AT, wasWaiting: true })])
  })

  it('reports a game that was not there before, as one that was not seen waiting', () => {
    const started = startedBetween([{ id: 'a' }], [game('a'), game('b')], AT)
    expect(started.map(s => [s.id, s.wasWaiting])).toEqual([['b', false]])
  })

  it('does not report games that were already running, nor lobbies still waiting', () => {
    expect(startedBetween([{ id: 'a' }, { id: 'l', pending: true }], [game('a'), game('l', { pending: true })], AT)).toEqual([])
  })

  it('does not report a lobby that appeared, only one that is running', () => {
    expect(startedBetween([], [game('l', { pending: true })], AT)).toEqual([])
  })

  it('reports nothing without a previous refresh to compare with', () => {
    expect(startedBetween(null, [game('a'), game('b')], AT)).toEqual([])
  })

  it('keeps the game type when there is one', () => {
    const [s] = startedBetween([], [game('a', { gameType: 'Clash' })], AT)
    expect(s.gameType).toBe('Clash')
  })

  it('after a long gap, ignores games that are merely there now but still reports a lobby seen starting', () => {
    const long = new Date(Date.parse(AT) - MAX_GAP_MS - 1000).toISOString()
    const short = new Date(Date.parse(AT) - 60_000).toISOString()
    const next = [game('l'), game('new')]
    const prev = [{ id: 'l', pending: true }]
    expect(startedBetween(prev, next, AT, long).map(s => s.id)).toEqual(['l'])
    expect(startedBetween(prev, next, AT, short).map(s => s.id)).toEqual(['l', 'new'])
  })
})
