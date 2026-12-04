import { NextRequest, NextResponse } from 'next/server'
import { getPrefs, savePrefs } from '@/lib/prefs'

export async function GET() {
  const prefs = await getPrefs({ fresh: true })
  return NextResponse.json(prefs)
}

const isIntIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const isNumIn = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

// Only the capacity settings are checked: a bad limit would silently break the
// "room for another game" verdict. Other keys are saved as sent, as before.
function capacityError(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const b = body as Record<string, unknown>
  // null removes the limit
  if ('maxGames' in b && b.maxGames !== null && !isIntIn(b.maxGames, 1, 500)) return 'maxGames must be a whole number from 1 to 500 (or null for no limit)'
  if ('capacityTargets' in b) {
    const t = b.capacityTargets as Record<string, unknown> | null
    if (typeof t !== 'object' || t === null) return 'capacityTargets must be an object'
    if (!isNumIn(t.medianHours, 0.1, 48)) return 'capacityTargets.medianHours must be a number from 0.1 to 48'
    if (!isIntIn(t.waiting, 0, 100)) return 'capacityTargets.waiting must be a whole number from 0 to 100'
  }
  return null
}

export async function POST(req: NextRequest) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const invalid = capacityError(body)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  try {
    await savePrefs(body as Parameters<typeof savePrefs>[0])
    const updated = await getPrefs({ fresh: true })
    return NextResponse.json(updated)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
