import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AfterGamePanel from '@/components/AfterGamePanel'
import { ReviewGame } from '@/lib/afterGame'

const game: ReviewGame = {
  id: 'yucata:77', platform: 'yucata', gameName: 'Oracle of Delphi - 12 Zeus Tiles - Beginner Map',
  gameType: 'Oracle of Delphi', gameUrl: 'https://www.yucata.de/en/game/77', players: ['Bob'],
}

let posts: { url: string; body: any }[]

beforeEach(() => {
  posts = []
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PUT') posts.push({ url, body: JSON.parse(String(init.body)) })
    if (url === '/api/ranking' && init?.method === 'POST') {
      return { ok: true, json: async () => ({ ok: true, result: { before: { rank: 34, score: 7.4 }, after: { rank: 27, score: 7.9 }, total: 296 } }) }
    }
    if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
    return { ok: true, json: async () => ({ notes: {} }) }
  }) as unknown as typeof fetch
})

describe('AfterGamePanel', () => {
  it('shows the game itself, not the table title, as the heading', () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Oracle of Delphi' })).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
  })

  it('saves the rating against the game itself and shows how its position moved', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: /^\+\+/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByText(/7\.9/)).toBeInTheDocument())
    const reaction = posts.find(p => p.url === '/api/ranking')!
    expect(reaction.body).toEqual({ action: 'reaction', ref: 'yucata:oracle of delphi', key: 'yucata:oracle of delphi', reaction: '++' })
    expect(screen.getByText(/#34 → #27 of 296/)).toBeInTheDocument()
  })

  it('shows the rating already given to the game, whichever play it was given after', async () => {
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ reactions: { 'yucata:oracle of delphi': '+' } }) }
      return base(url, init)
    }) as unknown as typeof fetch
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^\+ good/ })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('Skip closes it without saving a rating', async () => {
    const onClose = jest.fn()
    render(<AfterGamePanel game={game} onClose={onClose} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onClose).toHaveBeenCalled()
    expect(posts.find(p => p.url === '/api/ranking')).toBeUndefined()
  })
})
