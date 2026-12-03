import { kv } from '@vercel/kv'
import { Platform } from '../types'

// What every dashboard fetch tracks per platform (today's move counts, the
// response-time watch, the per-player watch, and the opponents those feed) used
// to sit in four hashes, so one fetch read four hashes per platform: about 30 of
// the database's monthly commands per fetch. They now share one hash per
// platform, each field prefixed by its section, so one read gets all four.
//
// The old keys are copied over once, the first time a platform is read; they
// are left in place (nothing reads them any more, and a rollback finds them).
// Only one request copies (a short lock); one that finds the copy running waits
// for it rather than writing anything.
export type Section = 'moveCounts' | 'responseWatch' | 'perPlayerWatch' | 'opponents'
export type TrackState = Record<Section, Record<string, unknown>>

const SECTIONS: Section[] = ['moveCounts', 'responseWatch', 'perPlayerWatch', 'opponents']
const PREFIX: Record<Section, string> = { moveCounts: 'm|', responseWatch: 'r|', perPlayerWatch: 'p|', opponents: 'o|' }
export const OLD_KEY: Record<Section, (platform: Platform) => string> = {
  moveCounts: p => `movecounts:v1:${p}`,
  responseWatch: p => `responsetimewatch:v1:${p}`,
  perPlayerWatch: p => `pptrack-watch:v1:${p}`,
  opponents: p => `opponents:v1:${p}`,
}
export const MIGRATED = '#migrated'
export const trackKey = (platform: Platform) => `track:v2:${platform}`
const lockKey = (platform: Platform) => `track:v2:${platform}:migrating`
const WAIT_STEP_MS = 250
const WAIT_STEPS = 20

export const field = (section: Section, id: string) => PREFIX[section] + id

function split(all: Record<string, unknown>): TrackState {
  const state: TrackState = { moveCounts: {}, responseWatch: {}, perPlayerWatch: {}, opponents: {} }
  for (const [k, v] of Object.entries(all)) {
    const section = SECTIONS.find(s => k.startsWith(PREFIX[s]))
    if (section) state[section][k.slice(PREFIX[section].length)] = v
  }
  return state
}

const migrated = (all: Record<string, unknown> | null): all is Record<string, unknown> => !!all && MIGRATED in all

async function migrate(platform: Platform): Promise<Record<string, unknown>> {
  const key = trackKey(platform)
  if (!(await kv.set(lockKey(platform), 1, { nx: true, ex: 30 }))) {
    for (let i = 0; i < WAIT_STEPS; i++) {
      await new Promise(r => setTimeout(r, WAIT_STEP_MS))
      const all = await kv.hgetall<Record<string, unknown>>(key)
      if (migrated(all)) return all
    }
    // callers treat this like any database hiccup: no tracking this round
    throw new Error(`tracking for ${platform} is still being moved to ${key}`)
  }
  // Nothing writes the new hash before it is marked as moved (every writer reads
  // first), so this copy overwrites nothing
  const olds = await Promise.all(SECTIONS.map(s => kv.hgetall<Record<string, unknown>>(OLD_KEY[s](platform))))
  const fields: Record<string, unknown> = {}
  SECTIONS.forEach((s, i) => { for (const [k, v] of Object.entries(olds[i] ?? {})) fields[field(s, k)] = v })
  fields[MIGRATED] = Date.now()
  await kv.hset(key, fields)
  return fields
}

export async function loadTrack(platform: Platform): Promise<TrackState> {
  const all = await kv.hgetall<Record<string, unknown>>(trackKey(platform))
  return split(migrated(all) ? all : await migrate(platform))
}

export async function getSection<T>(platform: Platform, section: Section): Promise<Record<string, T>> {
  return (await loadTrack(platform))[section] as Record<string, T>
}

export async function putSection(platform: Platform, section: Section, entries: Record<string, unknown>): Promise<void> {
  if (Object.keys(entries).length === 0) return
  await kv.hset(trackKey(platform), Object.fromEntries(Object.entries(entries).map(([k, v]) => [field(section, k), v])))
}

export async function deleteFromSection(platform: Platform, section: Section, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await kv.hdel(trackKey(platform), ...ids.map(id => field(section, id)))
}
