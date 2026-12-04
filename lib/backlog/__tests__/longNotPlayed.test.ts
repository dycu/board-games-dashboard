import { longNotPlayed, isHidden, hiddenForever, REMIND_AFTER_DAYS, ReminderHides } from '../longNotPlayed'
import { PlayedGame, playedKey } from '../played'
import { BacklogItem, BacklogList } from '../list'
import { Tier } from '../../ranking/rating'
import { Platform } from '../../types'

const now = Date.parse('2026-12-04')
const DAY = 864e5

const played = (platform: Platform, gameName: string, daysAgo: number | null, plays = 3): PlayedGame => ({
  platform,
  gameName,
  gameUrl: `https://x/${gameName}`,
  plays,
  playingNow: 0,
  lastPlayedAt: daysAgo === null ? null : new Date(now - daysAgo * DAY),
})

const item = (id: string, platform: Platform, gameName: string, lists: BacklogList[]): BacklogItem =>
  ({ id, platform, gameName, playUrl: 'https://x', addedAt: '2026-01-01T00:00:00.000Z', lists })

const run = (
  tiers: Record<string, Tier>,
  playedGames: PlayedGame[],
  extra: Partial<Parameters<typeof longNotPlayed>[0]> = {},
) => longNotPlayed({ tiers, played: playedGames, backlog: [], runningKeys: new Set(), hides: {}, now, ...extra })

describe('longNotPlayed', () => {
  it('lists a top game unplayed for 31 days but not one played 29 days ago', () => {
    const rows = run(
      { 'bga:wingspan': 'top', 'bga:ark nova': 'top' },
      [played('bga', 'Wingspan', 31), played('bga', 'Ark Nova', 29)],
    )
    expect(rows.map(r => r.key)).toEqual(['bga:wingspan'])
    expect(rows[0]).toMatchObject({
      platform: 'bga', gameName: 'Wingspan', tier: 'top', plays: 3, gameUrl: 'https://x/Wingspan',
    })
    expect(rows[0].lastPlayedAt?.getTime()).toBe(now - 31 * DAY)
    expect(REMIND_AFTER_DAYS).toEqual({ top: 30, great: 60 })
  })

  it('uses 60 days for great and never lists good or okay', () => {
    const rows = run(
      { 'bga:a': 'great', 'bga:b': 'great', 'bga:c': 'good', 'bga:d': 'okay' },
      [played('bga', 'A', 61), played('bga', 'B', 59), played('bga', 'C', 400), played('bga', 'D', 400)],
    )
    expect(rows.map(r => r.key)).toEqual(['bga:a'])
    expect(rows[0].tier).toBe('great')
  })

  it('skips games on the Play list (matched by backlogId, e.g. "It\'s a Wonderful World" vs id bga:itsawonderfulworld) but keeps ones only on Learn', () => {
    const rows = run(
      { "bga:it's a wonderful world": 'top', 'bga:wingspan': 'top' },
      [played('bga', "It's a Wonderful World", 100), played('bga', 'Wingspan', 100)],
      {
        backlog: [
          item('bga:itsawonderfulworld', 'bga', "It's a Wonderful World", ['play', 'solo']),
          item('bga:wingspan', 'bga', 'Wingspan', ['learn']),
        ],
      },
    )
    expect(rows.map(r => r.key)).toEqual(['bga:wingspan'])
  })

  it('skips games running now (runningKeys from playedKey, incl. gameType for table titles)', () => {
    const runningKeys = new Set([
      playedKey({ platform: 'obg', gameName: 'Antiquity — Grave farm', gameType: 'Antiquity' }),
      playedKey({ platform: 'bga', gameName: 'Wingspan' }),
    ])
    const rows = run(
      { 'obg:antiquity': 'top', 'bga:wingspan': 'top', 'bga:ark nova': 'top' },
      [played('obg', 'Antiquity', 100), played('bga', 'Wingspan', 100), played('bga', 'Ark Nova', 100)],
      { runningKeys },
    )
    expect(rows.map(r => r.key)).toEqual(['bga:ark nova'])
  })

  it('skips hidden-forever and snoozed-until-future games; shows a snooze that has expired', () => {
    const hides: ReminderHides = {
      'bga:a': 0,
      'bga:b': now + DAY,
      'bga:c': now - DAY,
    }
    expect(isHidden(hides, 'bga:a', now)).toBe(true)
    expect(isHidden(hides, 'bga:b', now)).toBe(true)
    expect(isHidden(hides, 'bga:c', now)).toBe(false)
    expect(isHidden(hides, 'bga:d', now)).toBe(false)
    const rows = run(
      { 'bga:a': 'top', 'bga:b': 'top', 'bga:c': 'top', 'bga:d': 'top' },
      [played('bga', 'A', 100), played('bga', 'B', 100), played('bga', 'C', 100), played('bga', 'D', 90)],
      { hides },
    )
    expect(rows.map(r => r.key)).toEqual(['bga:c', 'bga:d'])
  })

  it('includes a ranked game with no plays as lastPlayedAt null, plays 0, sorted after dated rows; name from nameOf or title-cased key', () => {
    const rows = run(
      { 'eighteenxx:1889': 'top', 'bga:terraforming mars': 'great', 'bga:wingspan': 'top' },
      [played('bga', 'Wingspan', 40)],
      { nameOf: key => (key === 'eighteenxx:1889' ? '1889: History of Shikoku Railways' : key) },
    )
    expect(rows.map(r => r.key)).toEqual(['bga:wingspan', 'eighteenxx:1889', 'bga:terraforming mars'])
    expect(rows[1]).toMatchObject({
      platform: 'eighteenxx', gameName: '1889: History of Shikoku Railways', tier: 'top',
      lastPlayedAt: null, plays: 0, gameUrl: null,
    })

    const fallback = run({ 'bga:terraforming mars': 'great' }, [])
    expect(fallback[0]).toMatchObject({ platform: 'bga', gameName: 'Terraforming Mars', lastPlayedAt: null, plays: 0 })
  })

  it('sorts by oldest lastPlayedAt first', () => {
    const rows = run(
      { 'bga:a': 'top', 'bga:b': 'great', 'bga:c': 'top' },
      [played('bga', 'A', 45), played('bga', 'B', 300), played('bga', 'C', 120)],
    )
    expect(rows.map(r => r.key)).toEqual(['bga:b', 'bga:c', 'bga:a'])
  })
})

describe('hiddenForever', () => {
  it('lists only the games hidden for good, named from history or the key', () => {
    const hides: ReminderHides = { 'bga:a': 0, 'bga:18chesapeake': 0, 'bga:b': now + DAY }
    expect(hiddenForever(hides, [played('bga', 'A', 10)])).toEqual([
      { key: 'bga:18chesapeake', name: '18chesapeake' },
      { key: 'bga:a', name: 'A' },
    ])
  })
})
