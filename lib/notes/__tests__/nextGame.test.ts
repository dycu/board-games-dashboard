import { collectNextGame, titleKey, type NextGameSource } from '../nextGame'
import { nextGameLines, withoutNextGameLine } from '../lines'

const game = (id: string, over: Partial<NextGameSource> = {}): NextGameSource => ({
  id, platform: 'bga', gameName: `Game ${id}`, at: 1000, ...over,
})

describe('nextGameLines', () => {
  it('picks the ➜ lines with their text and place among the saved lines', () => {
    expect(nextGameLines('🎯 goal\n➜ open with trains\nplain\n➜ bid low')).toEqual([
      { index: 1, text: 'open with trains' },
      { index: 3, text: 'bid low' },
    ])
  })

  it('counts places after blank lines are dropped, as the note is saved', () => {
    expect(nextGameLines('\n➜ first\n\n➜ second')).toEqual([{ index: 0, text: 'first' }, { index: 1, text: 'second' }])
  })

  it('ignores a ➜ with nothing after it, and notes without any', () => {
    expect(nextGameLines('➜\nplain')).toEqual([])
    expect(nextGameLines('')).toEqual([])
  })
})

describe('withoutNextGameLine', () => {
  const note = '🎯 goal\n➜ open with trains\n➜ bid low'
  it('takes out that line and keeps the rest', () => {
    expect(withoutNextGameLine(note, { index: 1, text: 'open with trains' })).toBe('🎯 goal\n➜ bid low')
  })

  it('finds the line by its text when the note moved on since it was read', () => {
    expect(withoutNextGameLine('➜ bid low\n🎯 goal', { index: 2, text: 'bid low' })).toBe('🎯 goal')
  })

  it('leaves the note alone when the line is no longer there', () => {
    expect(withoutNextGameLine(note, { index: 1, text: 'something else' })).toBe(note)
  })

  it('does not take a plain line that has the same text', () => {
    expect(withoutNextGameLine('bid low\n➜ bid low', { index: 1, text: 'bid low' })).toBe('bid low')
  })
})

describe('collectNextGame', () => {
  it('gathers ➜ lines by title, whichever game they were written on', () => {
    const map = collectNextGame(
      { a: '➜ one', b: '➜ two\n➜ three', c: 'no marker' },
      [game('a', { gameName: 'Clash' }), game('b', { gameName: 'Clash' }), game('c', { gameName: 'Clash' })],
    )
    const entries = map.get(titleKey('bga', 'Clash'))!
    expect(entries.map(e => e.noteId).sort()).toEqual(['a', 'b'])
    expect(entries.find(e => e.noteId === 'b')!.lines.map(l => l.text)).toEqual(['two', 'three'])
  })

  it('groups table titles under their game type, ignoring case, and keeps platforms apart', () => {
    const map = collectNextGame(
      { a: '➜ x', b: '➜ y', c: '➜ z' },
      [game('a', { gameName: 'Table 1', gameType: 'Antiquity' }), game('b', { gameName: 'antiquity' }), game('c', { platform: 'yucata', gameName: 'Antiquity' })],
    )
    expect(map.get(titleKey('bga', 'Antiquity'))!.map(e => e.noteId).sort()).toEqual(['a', 'b'])
    expect(map.get(titleKey('yucata', 'Antiquity'))!.map(e => e.noteId)).toEqual(['c'])
  })

  it('puts the newest game first', () => {
    const map = collectNextGame({ a: '➜ x', b: '➜ y' }, [game('a', { at: 1 }), game('b', { at: 2, gameName: 'Game a' })])
    expect(map.get(titleKey('bga', 'Game a'))!.map(e => e.noteId)).toEqual(['b', 'a'])
  })

  it('skips notes on games it does not know, and a game listed twice counts once', () => {
    const map = collectNextGame({ ghost: '➜ x', a: '➜ y' }, [game('a'), game('a')])
    expect([...map.values()].flat().map(e => e.noteId)).toEqual(['a'])
  })
})
