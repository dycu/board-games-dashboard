import { Game, Platform } from './types'

// The tail of the no-limit verdict; the dashboard turns it into a link to /pace
export const SET_A_LIMIT = 'Set a limit'

export interface CapacityVerdict {
  text: string
  full: boolean
  // A platform failed to fetch, so its games are missing from the count —
  // the real number can only be higher than what's shown
  lowerBound: boolean
  // When full: the running games nearest their end, i.e. where a slot frees up first
  closest: { name: string; percent: number }[]
  // No limit is set: the text ends with SET_A_LIMIT
  needsLimit: boolean
}

export function capacityVerdict({ games, maxGames, erroredPlatforms }: {
  games: Game[]
  maxGames?: number
  erroredPlatforms: Platform[]
}): CapacityVerdict {
  // A lobby still waiting for players isn't taking up a slot yet
  const running = games.filter(g => !g.pending)
  const count = running.length
  const lowerBound = erroredPlatforms.length > 0
  const atLeast = lowerBound ? '≥' : ''

  if (maxGames == null) {
    return {
      text: `${atLeast}${count} ${count === 1 ? 'game' : 'games'} running · ${SET_A_LIMIT}`,
      full: false, lowerBound, closest: [], needsLimit: true,
    }
  }

  if (count < maxGames) {
    const room = maxGames - count
    return {
      text: lowerBound
        ? `≥${count}/${maxGames} games · room for up to ${room}`
        : `${count}/${maxGames} games · room for ${room}`,
      full: false, lowerBound, closest: [], needsLimit: false,
    }
  }

  const closest = running
    .filter(g => g.progress != null)
    .sort((a, b) => b.progress!.percent - a.progress!.percent)
    .slice(0, 2)
    .map(g => ({ name: g.gameType || g.gameName, percent: Math.round(g.progress!.percent) }))
  const head = `Full (${atLeast}${count}/${maxGames})`
  return {
    text: closest.length > 0
      ? `${head} · closest to the end: ${closest.map(c => `${c.name} ${c.percent}%`).join(', ')}`
      : head,
    full: true, lowerBound, closest, needsLimit: false,
  }
}
