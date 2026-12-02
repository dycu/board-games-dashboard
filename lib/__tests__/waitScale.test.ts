import { niceTimeMax, formatDurationShort } from '../waitScale'

describe('niceTimeMax', () => {
  it('rounds up to a round value', () => {
    expect(niceTimeMax(50)).toBe(60)
    expect(niceTimeMax(2500)).toBe(3600)
    expect(niceTimeMax(7300)).toBe(3 * 3600)
    expect(niceTimeMax(100000)).toBe(2 * 86400)
  })
  it('goes by whole weeks beyond a week', () => {
    expect(niceTimeMax(8 * 86400)).toBe(14 * 86400)
  })
  it('keeps an exact step as it is', () => {
    expect(niceTimeMax(3600)).toBe(3600)
  })
})

describe('formatDurationShort', () => {
  it('is compact', () => {
    expect(formatDurationShort(0)).toBe('0')
    expect(formatDurationShort(45 * 60)).toBe('45m')
    expect(formatDurationShort(3600)).toBe('1h')
    expect(formatDurationShort(5400)).toBe('1.5h')
    expect(formatDurationShort(2 * 86400)).toBe('2d')
  })
})
