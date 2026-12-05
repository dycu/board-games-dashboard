import { NextResponse } from 'next/server'
import { getStartedGames } from '@/lib/startedGames/store'

export const dynamic = 'force-dynamic'

// The games that started, newest first (see lib/startedGames): for the History tab
export async function GET() {
  try {
    return NextResponse.json({ games: await getStartedGames(), fetchedAt: null })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
