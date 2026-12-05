import type { Platform } from '../types'
import { nextGameLines, type NextGameLine } from './lines'

// "For the next game" notes (lines marked ➜): written in the note of one game, but
// about its title, so they are collected by title and shown where a new game of it
// is started. A title is matched as everywhere else (Invite again, the backlog):
// same platform, same game type or name, ignoring case.
export const titleKey = (platform: Platform | string, name: string) => `${platform}:${name.toLowerCase()}`

export interface NextGameSource {
  id: string
  platform: Platform
  gameName: string
  gameType?: string
  at: number // when it last moved or finished, to put the newest first
}

export interface NextGameEntry {
  noteId: string
  gameName: string // the game the note is on, to say where it came from
  at: number
  lines: NextGameLine[]
}

// Every title's ➜ lines, newest game first. A note on a game the dashboard does not
// know (too old to be in its copies) cannot be placed, so it is left out.
export function collectNextGame(notes: Record<string, string>, games: NextGameSource[]): Map<string, NextGameEntry[]> {
  const byTitle = new Map<string, NextGameEntry[]>()
  const seen = new Set<string>()
  for (const g of games) {
    const note = notes[g.id]
    if (!note || seen.has(g.id)) continue
    seen.add(g.id)
    const lines = nextGameLines(note)
    if (lines.length === 0) continue
    const key = titleKey(g.platform, g.gameType || g.gameName)
    const list = byTitle.get(key) ?? []
    list.push({ noteId: g.id, gameName: g.gameName, at: g.at, lines })
    byTitle.set(key, list)
  }
  for (const list of byTitle.values()) list.sort((a, b) => b.at - a.at)
  return byTitle
}
