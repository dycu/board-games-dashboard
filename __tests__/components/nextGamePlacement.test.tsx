import { render, screen } from '@testing-library/react'
import NewGameEventRow from '@/components/NewGameEventRow'
import { resetNextGameNotesCache } from '@/hooks/useNextGameNotes'
import type { FinishedGame } from '@/lib/types'
import type { NewGameEvent } from '@/lib/newGames/diff'

// A new game is started from the new-games list too: what was written for the next
// game of that title shows there
let finished: FinishedGame[] | null = []
jest.mock('@/hooks/useFinishedSnapshot', () => ({ useFinishedSnapshot: () => finished }))
jest.mock('@/hooks/useActiveSnapshot', () => ({ useActiveSnapshot: () => [] }))
jest.mock('@/components/OpponentsProvider', () => ({ useOpponentsContext: () => ({ byPlatform: null }) }))

const event: NewGameEvent = { id: 'e1', at: '2026-12-05T10:00:00Z', source: 'bga', platform: 'bga', kind: 'new', name: 'Indonesia', url: 'https://x/indonesia' } as NewGameEvent

describe('NewGameEventRow', () => {
  it('shows the ➜ lines written for the next game of the title', async () => {
    resetNextGameNotesCache()
    finished = [{ id: 'bga:5', platform: 'bga', gameName: 'Indonesia', completedAt: new Date('2026-11-01'), completedAgo: '', gameUrl: 'https://x' }]
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: { 'bga:5': '➜ expand to Java first' } }) })) as unknown as typeof fetch
    render(<ul><NewGameEventRow event={event} lists={[]} disabled={false} onToggle={() => {}} /></ul>)
    expect(await screen.findByText(/expand to Java first/)).toBeInTheDocument()
  })

  it('shows nothing extra when the title has none', async () => {
    resetNextGameNotesCache()
    finished = []
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ notes: {} }) })) as unknown as typeof fetch
    render(<ul><NewGameEventRow event={event} lists={[]} disabled={false} onToggle={() => {}} /></ul>)
    expect(screen.queryByTestId('next-game-notes')).toBeNull()
  })
})
