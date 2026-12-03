import { NextResponse } from 'next/server'
import { getSnapshot } from '@/lib/finished/snapshot'

export const dynamic = 'force-dynamic'

// The server's copy of the finished games, for places that can't wait for a
// live fetch of every platform. See lib/finished/snapshot.ts.
export async function GET() {
  try {
    return NextResponse.json(await getSnapshot())
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
