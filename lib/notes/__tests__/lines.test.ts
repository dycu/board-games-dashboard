import { splitMarker, withMarker, nextMarker, moveLine, dropIndex, dropTarget, cleanNote } from '../lines'

describe('splitMarker / withMarker', () => {
  it('splits a leading marker from the text, whichever marker it is', () => {
    expect(splitMarker('🎯 advance roman roads')).toEqual({ marker: '🎯', text: 'advance roman roads' })
    expect(splitMarker('⚠️ barbarians in the west')).toEqual({ marker: '⚠️', text: 'barbarians in the west' })
    expect(splitMarker('➜ trade routes')).toEqual({ marker: '➜', text: 'trade routes' })
  })

  it('leaves a line with no marker alone, also one with an emoji elsewhere', () => {
    expect(splitMarker('just a line')).toEqual({ marker: null, text: 'just a line' })
    expect(splitMarker('go 🎯 later')).toEqual({ marker: null, text: 'go 🎯 later' })
  })

  it('puts a marker back in front of the text', () => {
    expect(withMarker('goal', '🎯')).toBe('🎯 goal')
    expect(withMarker('goal', null)).toBe('goal')
    expect(splitMarker(withMarker('goal', '⚠️'))).toEqual({ marker: '⚠️', text: 'goal' })
  })
})

describe('nextMarker', () => {
  it('cycles none, goal, watch out, next game, none', () => {
    expect(nextMarker(null)).toBe('🎯')
    expect(nextMarker('🎯')).toBe('⚠️')
    expect(nextMarker('⚠️')).toBe('➜')
    expect(nextMarker('➜')).toBeNull()
  })
})

describe('moveLine', () => {
  it('moves a row to the index it should end up at', () => {
    expect(moveLine(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveLine(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
  })

  it('returns the same rows for no move or an index outside them', () => {
    const rows = ['a', 'b']
    expect(moveLine(rows, 1, 1)).toBe(rows)
    expect(moveLine(rows, 0, 2)).toBe(rows)
    expect(moveLine(rows, -1, 0)).toBe(rows)
  })
})

describe('dropIndex / dropTarget', () => {
  it('counts the rows whose middle is above the pointer', () => {
    expect(dropIndex([10, 30, 50], 5)).toBe(0)
    expect(dropIndex([10, 30, 50], 35)).toBe(2)
    expect(dropIndex([10, 30, 50], 99)).toBe(3)
  })

  it('turns a drop position into where the dragged row ends up', () => {
    expect(dropTarget(0, 3)).toBe(2) // after the last
    expect(dropTarget(2, 0)).toBe(0) // before the first
    expect(dropTarget(1, 1)).toBe(1) // where it was
    expect(dropTarget(1, 2)).toBe(1) // just after itself, also where it was
  })
})

describe('cleanNote', () => {
  it('trims, and drops empty lines and lines that are only a marker', () => {
    expect(cleanNote('🎯 goal\n\n  next  \n⚠️ \n➜')).toBe('🎯 goal\nnext')
  })
})
