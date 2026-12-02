import { isReadyLobby, takeNewlyReady, formatLobbyReadyMessage } from '../lobbies'
import { pendingLobbyText, isLobbyReady } from '../connectors/utils'

const lobby = (id: string, joined: number, needed?: number) => ({ id, pending: true, currentPlayer: pendingLobbyText(joined, needed) })

describe('isLobbyReady (the contract with pendingLobbyText)', () => {
  it('is true exactly when every seat is taken', () => {
    expect(isLobbyReady(pendingLobbyText(3, 3))).toBe(true)
    expect(isLobbyReady(pendingLobbyText(4, 3))).toBe(true)
    expect(isLobbyReady(pendingLobbyText(2, 3))).toBe(false)
  })

  it('never claims ready when the platform reports no seat total', () => {
    expect(isLobbyReady(pendingLobbyText(5))).toBe(false)
    expect(isLobbyReady(undefined)).toBe(false)
  })
})

describe('isReadyLobby', () => {
  it('needs a pending game that is full', () => {
    expect(isReadyLobby(lobby('a', 3, 3))).toBe(true)
    expect(isReadyLobby(lobby('b', 1, 3))).toBe(false)
    expect(isReadyLobby({ id: 'c', pending: false, currentPlayer: pendingLobbyText(3, 3) })).toBe(false)
  })
})

describe('takeNewlyReady', () => {
  it('announces a lobby the first time it is full', () => {
    const { newly, announced } = takeNewlyReady(new Set(), [lobby('a', 3, 3), lobby('b', 1, 3)])
    expect(newly).toEqual(['a'])
    expect([...announced]).toEqual(['a'])
  })

  it('does not announce it again on later fetches while it stays full', () => {
    const first = takeNewlyReady(new Set(), [lobby('a', 3, 3)])
    expect(takeNewlyReady(first.announced, [lobby('a', 3, 3)]).newly).toEqual([])
  })

  it('announces again if it drops below full and fills up again', () => {
    const full = takeNewlyReady(new Set(), [lobby('a', 3, 3)])
    const short = takeNewlyReady(full.announced, [lobby('a', 2, 3)])
    expect(short.announced.has('a')).toBe(false)
    expect(takeNewlyReady(short.announced, [lobby('a', 3, 3)]).newly).toEqual(['a'])
  })

  it('leaves a game that is missing from this fetch alone (a platform still loading)', () => {
    const { announced } = takeNewlyReady(new Set(['a']), [lobby('b', 1, 3)])
    expect(announced.has('a')).toBe(true)
  })

  it('forgets a lobby once it is no longer pending (it started)', () => {
    const { announced } = takeNewlyReady(new Set(['a']), [{ id: 'a', pending: false, currentPlayer: 'x' }])
    expect(announced.has('a')).toBe(false)
  })
})

describe('formatLobbyReadyMessage', () => {
  it('names a few games, then just counts', () => {
    expect(formatLobbyReadyMessage(['Hansa Teutonica'])).toBe('✅ Everyone has joined — ready to start: Hansa Teutonica')
    expect(formatLobbyReadyMessage(['A', 'B', 'C', 'D'])).toBe('✅ Everyone has joined 4 waiting games — ready to start')
  })
})
