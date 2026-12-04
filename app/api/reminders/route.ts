import { NextRequest, NextResponse } from 'next/server'
import { getHides, hide, restore } from '@/lib/reminders/store'
import { SNOOZE_DAYS } from '@/lib/backlog/longNotPlayed'

export const dynamic = 'force-dynamic'

const DAY = 864e5

export async function GET() {
  try {
    return NextResponse.json({ hides: await getHides() })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  let body: { action?: unknown; key?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const { action, key } = body
  if (typeof key !== 'string' || !/^[a-z0-9]+:.+$/.test(key)) {
    return NextResponse.json({ error: 'key (platform:id) is required' }, { status: 400 })
  }
  try {
    if (action === 'snooze') await hide(key, Date.now() + SNOOZE_DAYS * DAY)
    else if (action === 'never') await hide(key, 0)
    else if (action === 'restore') await restore(key)
    else return NextResponse.json({ error: 'unknown action' }, { status: 400 })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
