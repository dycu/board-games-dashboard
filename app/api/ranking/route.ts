import { NextRequest, NextResponse } from 'next/server'
import { isReaction } from '@/lib/ranking/rating'
import { getRanking, setReaction, setTier, setReviewed, setDismissed, addDuel, addDuels, undoDuels, resetGame, isTier } from '@/lib/ranking/store'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return NextResponse.json(await getRanking())
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

const isKey = (v: unknown): v is string => typeof v === 'string' && v.length > 0

export async function POST(req: NextRequest) {
  let body: { action?: unknown; key?: unknown; tier?: unknown; a?: unknown; b?: unknown; winner?: unknown; duels?: unknown; count?: unknown; seen?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  try {
    if (body.action === 'tier') {
      if (!isKey(body.key) || !(body.tier === null || isTier(body.tier))) {
        return NextResponse.json({ error: 'key and tier (top|great|good|okay|null) are required' }, { status: 400 })
      }
      await setTier(body.key, body.tier)
    } else if (body.action === 'duel') {
      const { a, b, winner } = body
      if (!isKey(a) || !isKey(b) || a === b || !(winner === null || winner === a || winner === b)) {
        return NextResponse.json({ error: 'a, b (different) and winner (a, b or null for a tie) are required' }, { status: 400 })
      }
      await addDuel({ a, b, winner })
    } else if (body.action === 'duels') {
      // a best-of-N answer: the winner against each of the others, in one request
      const list = body.duels
      const valid = Array.isArray(list) && list.length >= 1 && list.length <= 10 && list.every(d =>
        d && isKey(d.a) && isKey(d.b) && d.a !== d.b && (d.winner === null || d.winner === d.a || d.winner === d.b))
      if (!valid) return NextResponse.json({ error: 'duels must be 1-10 of {a, b (different), winner (a, b or null)}' }, { status: 400 })
      await addDuels((list as { a: string; b: string; winner: string | null }[]).map(d => ({ a: d.a, b: d.b, winner: d.winner })))
    } else if (body.action === 'dismissed') {
      // "Not now" on a suggested move (tier null takes it back)
      if (!isKey(body.key) || !(body.tier === null || isTier(body.tier))) {
        return NextResponse.json({ error: 'key and tier (top|great|good|okay|null) are required' }, { status: 400 })
      }
      if (body.tier === null) await setDismissed(body.key, null)
      else {
        if (typeof body.seen !== 'number' || !Number.isInteger(body.seen) || body.seen < 0) {
          return NextResponse.json({ error: 'seen (the game\'s duel count) is required' }, { status: 400 })
        }
        await setDismissed(body.key, { tier: body.tier, duels: body.seen })
      }
    } else if (body.action === 'reaction') {
      // − / + / ++ after a finished play (null takes it back); `ref` is that play's id
      const { ref, key, reaction } = body as { ref?: unknown; key?: unknown; reaction?: unknown }
      if (!isKey(ref) || !isKey(key) || !(reaction === null || isReaction(reaction))) {
        return NextResponse.json({ error: 'ref, key and reaction (-|+|++|null) are required' }, { status: 400 })
      }
      return NextResponse.json({ ok: true, result: await setReaction(ref, key, reaction) })
    } else if (body.action === 'reviewed') {
      if (!isKey(body.key) || !(body.tier === null || isTier(body.tier))) {
        return NextResponse.json({ error: 'key and tier (top|great|good|okay|null) are required' }, { status: 400 })
      }
      await setReviewed(body.key, body.tier)
    } else if (body.action === 'reset') {
      if (!isKey(body.key)) return NextResponse.json({ error: 'key is required' }, { status: 400 })
      await resetGame(body.key)
    } else if (body.action === 'undo') {
      const count = typeof body.count === 'number' && Number.isInteger(body.count) && body.count >= 1 && body.count <= 10 ? body.count : 1
      await undoDuels(count)
    } else {
      return NextResponse.json({ error: 'unknown action' }, { status: 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
