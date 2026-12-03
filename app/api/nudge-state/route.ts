import { NextRequest, NextResponse } from 'next/server'
import { getNudgeState, markHandled, setOff, setWildcardDismissed } from '@/lib/nudgeStateStore'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return NextResponse.json(await getNudgeState())
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  let body: { action?: unknown; ids?: unknown; off?: unknown; day?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  try {
    if (body.action === 'handled') {
      const ids = body.ids
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 300 || !ids.every(i => typeof i === 'string' && i.length > 0 && !i.startsWith('#'))) {
        return NextResponse.json({ error: 'ids must be 1-300 non-empty strings' }, { status: 400 })
      }
      await markHandled(ids as string[])
    } else if (body.action === 'off') {
      if (typeof body.off !== 'boolean') return NextResponse.json({ error: 'off (true|false) is required' }, { status: 400 })
      await setOff(body.off)
    } else if (body.action === 'wildcard') {
      if (typeof body.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.day)) return NextResponse.json({ error: 'day (YYYY-MM-DD) is required' }, { status: 400 })
      await setWildcardDismissed(body.day)
    } else {
      return NextResponse.json({ error: 'unknown action' }, { status: 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
