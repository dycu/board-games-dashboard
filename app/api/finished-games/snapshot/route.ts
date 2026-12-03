import { NextResponse } from 'next/server'
import { getSnapshot } from '@/lib/finished/snapshot'

export const dynamic = 'force-dynamic'

// The server's copy of the finished games, for places that can't wait for a
// live fetch of every platform. See lib/finished/snapshot.ts.
export async function GET() {
  try {
    // the browser keeps it too, so another visit within a few minutes asks nobody
    return NextResponse.json(await getSnapshot(), { headers: { 'Cache-Control': 'private, max-age=300' } })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
