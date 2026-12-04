import { kv } from '@vercel/kv'
import type { ReminderHides } from '@/lib/backlog/longNotPlayed'

// Games the user snoozed or never wants suggested again from the "long not
// played" list, kept on the server so every device agrees. One hash: a field
// per game key, valued with the time it stays hidden until (0 = for good).
const KEY = 'reminders:v1'

export async function getHides(now = Date.now()): Promise<ReminderHides> {
  const all = (await kv.hgetall<Record<string, string | number>>(KEY)) ?? {}
  const hides: ReminderHides = {}
  const expired: string[] = []
  for (const [key, value] of Object.entries(all)) {
    const until = Number(value)
    if (until !== 0 && until <= now) expired.push(key)
    else hides[key] = until
  }
  // a snooze that ran out means nothing any more, so it is cleared rather than kept forever
  if (expired.length > 0) await kv.hdel(KEY, ...expired)
  return hides
}

export async function hide(key: string, until: number): Promise<void> {
  await kv.hset(KEY, { [key]: until })
}

export async function restore(key: string): Promise<void> {
  await kv.hdel(KEY, key)
}
