import { kv } from '@vercel/kv'
import { UserPrefs, DEFAULT_PREFS } from './types'

const KEY = 'user-prefs'

// Every games fetch (and the platform proxies it calls) reads the prefs, which
// change only when a setting is saved. A server instance reuses what it read for
// MEMO_MS, so a setting saved on another device can take that long to reach it.
// Where that would show (the settings page, the connection test, saving itself),
// callers ask for { fresh: true }.
export const MEMO_MS = 30_000
let memo: { at: number; prefs: UserPrefs } | null = null

// each caller gets its own copy, so one changing it can't change what the next one reads
const copy = (p: UserPrefs): UserPrefs => JSON.parse(JSON.stringify(p))

export async function getPrefs(opts?: { fresh?: boolean }): Promise<UserPrefs> {
  if (!opts?.fresh && memo && Date.now() - memo.at < MEMO_MS) return copy(memo.prefs)
  try {
    const stored = await kv.get<UserPrefs>(KEY)
    const prefs = stored ?? DEFAULT_PREFS
    memo = { at: Date.now(), prefs }
    return copy(prefs)
  } catch {
    return DEFAULT_PREFS
  }
}

export async function savePrefs(partial: Partial<UserPrefs>): Promise<void> {
  const current = await getPrefs({ fresh: true })
  const next = { ...current, ...partial }
  await kv.set(KEY, next)
  memo = { at: Date.now(), prefs: next }
}
