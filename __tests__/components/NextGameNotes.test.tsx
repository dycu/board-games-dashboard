import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import NextGameNotes from '@/components/NextGameNotes'
import { NOTES_CHANGED, resetNextGameNotesCache } from '@/hooks/useNextGameNotes'
import type { FinishedGame, Game } from '@/lib/types'

let active: Game[] | null = []
let finished: FinishedGame[] | null = []
jest.mock('@/hooks/useActiveSnapshot', () => ({ useActiveSnapshot: () => active }))
jest.mock('@/hooks/useFinishedSnapshot', () => ({ useFinishedSnapshot: () => finished }))
jest.mock('@/lib/notify', () => ({ reportNotice: jest.fn() }))
import { reportNotice } from '@/lib/notify'

const game = (id: string, over: Partial<Game> = {}): Game => ({
  id, platform: 'boardgamers', gameName: 'Clash', myTurn: false, lastMoveAt: new Date('2026-12-04T10:00:00Z'), lastMoveAgo: '',
  urgent: false, gameUrl: `https://x/${id}`, platformUrl: 'https://x', players: [], ...over,
})
const done = (id: string, over: Partial<FinishedGame> = {}): FinishedGame => ({
  id, platform: 'boardgamers', gameName: 'Clash', completedAt: new Date('2026-11-01T10:00:00Z'), completedAgo: '', gameUrl: `https://x/${id}`, ...over,
})

let notes: Record<string, string>
let puts: { id: string; text: string }[]
let putOk: boolean

beforeEach(() => {
  resetNextGameNotesCache()
  active = [game('boardgamers:eden')]
  finished = []
  notes = { 'boardgamers:eden': '🎯 win\n➜ open with roads\n➜ keep gold' }
  puts = []
  putOk = true
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body))
      puts.push(body)
      if (!putOk) return { ok: false, json: async () => ({ error: 'nope' }) }
      if (body.text) notes[body.id] = body.text; else delete notes[body.id]
      return { ok: true, json: async () => ({ notes }) }
    }
    return { ok: true, json: async () => ({ notes }) }
  }) as unknown as typeof fetch
})

describe('NextGameNotes', () => {
  it('shows the lines marked ➜ for the title, where a new game of it starts', async () => {
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    expect(await screen.findByText(/open with roads/)).toBeInTheDocument()
    expect(screen.getByText(/keep gold/)).toBeInTheDocument()
    expect(screen.queryByText(/win/)).toBeNull() // the 🎯 goal is for that game only
    expect(screen.getAllByText(/For next time/)).toHaveLength(2)
  })

  it('says which game a line comes from', async () => {
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    const line = await screen.findByText(/open with roads/)
    expect(line).toHaveAttribute('title', 'From your note on Clash')
  })

  it('shows nothing for another title or platform, or when no note has a ➜', async () => {
    const { container, rerender } = render(<NextGameNotes platform="boardgamers" gameName="Brass" />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    rerender(<NextGameNotes platform="bga" gameName="Clash" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('also finds lines on games that have finished', async () => {
    active = []
    finished = [done('boardgamers:old')]
    notes = { 'boardgamers:old': '➜ never trade early' }
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    expect(await screen.findByText(/never trade early/)).toBeInTheDocument()
  })

  it('"✓ used" takes the line out of the note it was written in, and out of the view', async () => {
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    await screen.findByText(/open with roads/)
    await userEvent.click(screen.getByRole('button', { name: 'Mark used: open with roads' }))
    expect(screen.queryByText(/open with roads/)).toBeNull()
    expect(screen.getByText(/keep gold/)).toBeInTheDocument()
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toEqual({ id: 'boardgamers:eden', text: '🎯 win\n➜ keep gold' })
  })

  it('deletes the note when the used line was all it had', async () => {
    notes = { 'boardgamers:eden': '➜ only this' }
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Mark used: only this' }))
    await waitFor(() => expect(puts).toEqual([{ id: 'boardgamers:eden', text: '' }]))
  })

  it('tells the rest of the page, so its own copy of the notes reloads', async () => {
    const changed = jest.fn()
    window.addEventListener(NOTES_CHANGED, changed)
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Mark used: keep gold' }))
    await waitFor(() => expect(changed).toHaveBeenCalled())
    window.removeEventListener(NOTES_CHANGED, changed)
  })

  it('puts the line back and says so when the save fails', async () => {
    putOk = false
    render(<NextGameNotes platform="boardgamers" gameName="Clash" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Mark used: keep gold' }))
    await waitFor(() => expect(reportNotice).toHaveBeenCalledWith('error', expect.stringContaining("didn't update")))
    expect(await screen.findByText(/keep gold/)).toBeInTheDocument()
  })
})
