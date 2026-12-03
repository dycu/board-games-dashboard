// Test helper (not used by the app): the tracking tests were written against the
// four old per-section keys (movecounts:v1:<platform>, ...). This makes a mocked kv
// answer for the shared hash (track:v2:<platform>, see ./store.ts) out of those
// old keys, so the same tests, unchanged, check the shared hash behaves exactly
// like the four keys did.
import { OLD_KEY, MIGRATED, Section, field } from './store'
import type { Platform } from '../types'

const SECTIONS: Section[] = ['moveCounts', 'responseWatch', 'perPlayerWatch', 'opponents']
const TRACK = /^track:v2:([^:]+)$/

type Fields = Record<string, unknown>
interface MockedKv { hgetall: unknown; hset: unknown; hdel: unknown }

function sectionOf(f: string): { section: Section; id: string } | null {
  for (const section of SECTIONS) {
    const prefix = field(section, '')
    if (f.startsWith(prefix)) return { section, id: f.slice(prefix.length) }
  }
  return null
}

export function routeTrackToOldKeys(kv: MockedKv): void {
  const hgetall = kv.hgetall as jest.Mock
  const hset = kv.hset as jest.Mock
  const hdel = kv.hdel as jest.Mock
  const read = hgetall.getMockImplementation() as (k: string) => Promise<Fields | null>
  const write = hset.getMockImplementation() as (k: string, v: Fields) => Promise<unknown>
  const remove = hdel.getMockImplementation() as (k: string, ...f: string[]) => Promise<unknown>

  hgetall.mockImplementation(async (k: string) => {
    const m = TRACK.exec(k)
    if (!m) return read(k)
    const out: Fields = { [MIGRATED]: 1 }
    for (const s of SECTIONS) {
      for (const [id, v] of Object.entries((await read(OLD_KEY[s](m[1] as Platform))) ?? {})) out[field(s, id)] = v
    }
    return out
  })
  hset.mockImplementation(async (k: string, v: Fields) => {
    const m = TRACK.exec(k)
    if (!m) return write(k, v)
    const bySection = new Map<Section, Fields>()
    for (const [f, value] of Object.entries(v)) {
      const at = sectionOf(f)
      if (!at) continue
      bySection.set(at.section, { ...(bySection.get(at.section) ?? {}), [at.id]: value })
    }
    for (const [s, fields] of bySection) await write(OLD_KEY[s](m[1] as Platform), fields)
  })
  hdel.mockImplementation(async (k: string, ...fs: string[]) => {
    const m = TRACK.exec(k)
    if (!m) return remove(k, ...fs)
    const bySection = new Map<Section, string[]>()
    for (const f of fs) {
      const at = sectionOf(f)
      if (at) bySection.set(at.section, [...(bySection.get(at.section) ?? []), at.id])
    }
    for (const [s, ids] of bySection) await remove(OLD_KEY[s](m[1] as Platform), ...ids)
  })
}
